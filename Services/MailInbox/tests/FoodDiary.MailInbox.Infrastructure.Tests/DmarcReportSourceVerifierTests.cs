using System.Security.Cryptography;
using System.Text;
using FoodDiary.MailInbox.Application.Messages.Models;
using FoodDiary.MailInbox.Infrastructure.Services;
using MimeKit;
using MimeKit.Cryptography;

namespace FoodDiary.MailInbox.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class DmarcReportSourceVerifierTests {
    private const string GoogleSender = "noreply-dmarc-support@google.com";
    private const string GoogleDomain = "google.com";
    private const string ReportDomain = "fooddiary.club";
    private const string Selector = "report";
    private static readonly DmarcReportPreview Report = new(GoogleDomain, "report-id", ReportDomain, DateRangeStartUtc: null, DateRangeEndUtc: null, []);

    [Theory]
    [InlineData(GoogleSender, GoogleDomain, GoogleDomain)]
    [InlineData("dmarc_support@corp.mail.ru", "mail.ru", "Mail.Ru.")]
    [InlineData("dmarc-support@alerts.comcast.net", "alerts.comcast.net", "comcast.net")]
    public async Task IsVerifiedAsync_WhenProviderSignsTheFullReport_ReturnsTrue(
        string source,
        string signerDomain,
        string organization) {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(
            source,
            signerDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        var verifier = new DmarcReportSourceVerifier(resolver);

        bool verified = await verifier.IsVerifiedAsync(
            rawMime,
            Report with { OrganizationName = organization },
            CancellationToken.None);

        Assert.True(verified);
        Assert.Equal($"{Selector}._domainkey.{signerDomain}", Assert.Single(resolver.Queries));
    }

    [Theory]
    [InlineData("someone@google.com", GoogleDomain, GoogleDomain, ReportDomain)]
    [InlineData(GoogleSender, "other.example", GoogleDomain, ReportDomain)]
    [InlineData(GoogleSender, GoogleDomain, "other.example", ReportDomain)]
    [InlineData(GoogleSender, GoogleDomain, GoogleDomain, "other.example")]
    public async Task IsVerifiedAsync_WhenReportIdentityIsOutsideScope_DoesNotResolveAKey(
        string source,
        string signerDomain,
        string organization,
        string reportDomain) {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(
            source,
            signerDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        var verifier = new DmarcReportSourceVerifier(resolver);

        bool verified = await verifier.IsVerifiedAsync(
            rawMime,
            Report with { Domain = reportDomain, OrganizationName = organization },
            CancellationToken.None);

        Assert.False(verified);
        Assert.Empty(resolver.Queries);
    }

    [Theory]
    [InlineData("Content-Type")]
    [InlineData("Content-Transfer-Encoding")]
    public async Task IsVerifiedAsync_WhenTheSignatureOmitsABodyHeader_DoesNotResolveAKey(string omittedHeader) {
        string[] signedHeaders = [.. new[] { "From", "Content-Type", "Content-Transfer-Encoding" }
            .Where(header => !string.Equals(header, omittedHeader, StringComparison.Ordinal))];
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain, signedHeaders);
        var verifier = new DmarcReportSourceVerifier(resolver);

        bool verified = await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None);

        Assert.False(verified);
        Assert.Empty(resolver.Queries);
    }

    [Fact]
    public async Task IsVerifiedAsync_WhenBodyChangesAfterSigning_ReturnsFalse() {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(
            GoogleSender,
            GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"],
            static message => ((TextPart)message.Body!).Text = "Changed report.");
        var verifier = new DmarcReportSourceVerifier(resolver);

        bool verified = await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None);

        Assert.False(verified);
    }

    [Theory]
    [InlineData("From", GoogleSender)]
    [InlineData("Content-Type", "text/plain; charset=utf-8")]
    [InlineData("Content-Transfer-Encoding", "base64")]
    public async Task IsVerifiedAsync_WhenTopLevelHeaderIsAmbiguous_DoesNotResolveAKey(string name, string value) {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(
            GoogleSender,
            GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        byte[] ambiguousMime = [.. Encoding.ASCII.GetBytes($"{name}: {value}\r\n"), .. rawMime];
        var verifier = new DmarcReportSourceVerifier(resolver);

        bool verified = await verifier.IsVerifiedAsync(ambiguousMime, Report, CancellationToken.None);

        Assert.False(verified);
        Assert.Empty(resolver.Queries);
    }

    [Theory]
    [InlineData("d=google.com; d=google.com; a=rsa-sha256; h=from:content-type")]
    [InlineData("d=google.com; malformed; a=rsa-sha256; h=from:content-type")]
    [InlineData("d=google.com; a=rsa-sha256; l=1; h=from:content-type")]
    public async Task IsVerifiedAsync_WhenSignatureTagsCannotDescribeTheFullReport_DoesNotResolveAKey(string tags) {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"], message => {
                message.Headers.RemoveAll(HeaderId.DkimSignature);
                message.Headers.Add(HeaderId.DkimSignature, tags);
            });
        var verifier = new DmarcReportSourceVerifier(resolver);

        Assert.False(await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None));
        Assert.Empty(resolver.Queries);
    }

    [Fact]
    public async Task IsVerifiedAsync_WhenTooManySignaturesArePresent_DoesNotResolveAKey() {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"], static message => {
                for (int index = 0; index < 8; index++) {
                    message.Headers.Add(HeaderId.DkimSignature, "d=google.com; a=rsa-sha256; h=from:content-type");
                }
            });
        var verifier = new DmarcReportSourceVerifier(resolver);

        Assert.False(await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None));
        Assert.Empty(resolver.Queries);
    }

    [Fact]
    public async Task IsVerifiedAsync_WhenResolverFails_LeavesReportUnverified() {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        resolver.Failure = new IOException("Synthetic resolver failure");
        var verifier = new DmarcReportSourceVerifier(resolver);

        Assert.False(await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None));
        Assert.Equal($"{Selector}._domainkey.{GoogleDomain}", Assert.Single(resolver.Queries));
    }

    [Fact]
    public async Task IsVerifiedAsync_WhenResolverTimesOutWithoutCallerCancellation_LeavesReportUnverified() {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        resolver.Failure = new TimeoutException("Synthetic resolver timeout");
        var verifier = new DmarcReportSourceVerifier(resolver);

        Assert.False(await verifier.IsVerifiedAsync(rawMime, Report, CancellationToken.None));
        Assert.Equal($"{Selector}._domainkey.{GoogleDomain}", Assert.Single(resolver.Queries));
    }

    [Fact]
    public async Task IsVerifiedAsync_WhenMimeCannotBeParsed_LeavesReportUnverifiedWithoutDns() {
        var resolver = new StaticDnsResolver("unused fixture key");
        var verifier = new DmarcReportSourceVerifier(resolver);

        Assert.False(await verifier.IsVerifiedAsync([], Report, CancellationToken.None));
        Assert.Empty(resolver.Queries);
    }

    [Fact]
    public async Task IsVerifiedAsync_PropagatesAnAlreadyCanceledRequestBeforeCheckingTheReport() {
        var resolver = new StaticDnsResolver("unused fixture key");
        var verifier = new DmarcReportSourceVerifier(resolver);
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();

        OperationCanceledException error = await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            verifier.IsVerifiedAsync([], Report with { Domain = "other.example" }, cancellation.Token));

        Assert.Equal(cancellation.Token, error.CancellationToken);
        Assert.Empty(resolver.Queries);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task IsVerifiedAsync_StopsWaitingForDnsOnBudgetOrCallerCancellation(bool cancelCaller) {
        (byte[] rawMime, StaticDnsResolver resolver) = CreateSignedReport(GoogleSender, GoogleDomain,
            ["From", "Content-Type", "Content-Transfer-Encoding"]);
        var started = new TaskCompletionSource<CancellationToken>(TaskCreationOptions.RunContinuationsAsynchronously);
        var unansweredLookup = new TaskCompletionSource<DnsTxtResponse>(TaskCreationOptions.RunContinuationsAsynchronously);
        resolver.Resolve = token => {
            started.SetResult(token);
            return unansweredLookup.Task.WaitAsync(token);
        };
        var verifier = new DmarcReportSourceVerifier(resolver);
        using var caller = new CancellationTokenSource();
        var timeout = TimeSpan.FromSeconds(10);

        Task<bool> verification = verifier.IsVerifiedAsync(rawMime, Report, caller.Token);
        CancellationToken resolverToken = await started.Task.WaitAsync(timeout, caller.Token);
        if (cancelCaller) {
            await caller.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => verification.WaitAsync(timeout, CancellationToken.None));
        } else {
            Assert.False(await verification.WaitAsync(timeout, caller.Token));
        }

        Assert.True(resolverToken.IsCancellationRequested);
        Assert.Equal($"{Selector}._domainkey.{GoogleDomain}", Assert.Single(resolver.Queries));
    }

    private static (byte[] RawMime, StaticDnsResolver Resolver) CreateSignedReport(
        string from,
        string domain,
        string[] signedHeaders,
        Action<MimeMessage>? afterSigning = null) {
        using var rsa = RSA.Create();
        string publicKey = Convert.ToBase64String(rsa.ExportSubjectPublicKeyInfo());
        using var privateKey = new MemoryStream(Encoding.ASCII.GetBytes(rsa.ExportRSAPrivateKeyPem()));
        var signer = new DkimSigner(privateKey, domain, Selector) {
            HeaderCanonicalizationAlgorithm = DkimCanonicalizationAlgorithm.Relaxed,
            BodyCanonicalizationAlgorithm = DkimCanonicalizationAlgorithm.Relaxed,
            SignatureAlgorithm = DkimSignatureAlgorithm.RsaSha256,
        };

        using var message = new MimeMessage {
            Body = new TextPart("plain") { Text = "Example report content.", ContentTransferEncoding = ContentEncoding.Base64 },
        };
        message.From.Add(MailboxAddress.Parse(from));
        FormatOptions format = FormatOptions.Default.Clone();
        format.NewLineFormat = NewLineFormat.Dos;
        signer.Sign(format, message, signedHeaders);
        afterSigning?.Invoke(message);

        using var output = new MemoryStream();
        message.WriteTo(format, output);
        return (output.ToArray(), new StaticDnsResolver($"v=DKIM1; k=rsa; p={publicKey}"));
    }

    [ExcludeFromCodeCoverage]
    private sealed class StaticDnsResolver(string record) : IDnsResolver {
        public List<string> Queries { get; } = [];
        public Exception? Failure { get; set; }
        public Func<CancellationToken, Task<DnsTxtResponse>>? Resolve { get; set; }

        public DnsTxtResponse QueryTxt(string domain, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<DnsTxtResponse> QueryTxtAsync(string domain, CancellationToken cancellationToken = default) {
            cancellationToken.ThrowIfCancellationRequested();
            Queries.Add(domain.TrimEnd('.'));
            if (Resolve is { } resolve) {
                return resolve(cancellationToken);
            }
            return Failure is { } exception ? Task.FromException<DnsTxtResponse>(exception) : Task.FromResult(new DnsTxtResponse([record]));
        }
    }
}
