using DnsClient;
using DnsClient.Protocol;
using MimeKit.Cryptography;

namespace FoodDiary.MailInbox.Infrastructure.Services;

public sealed class DmarcReportDnsKeyLocator(ILookupClient dns) : IDnsResolver {
    private const string DomainKeySeparator = "._domainkey.";
    private const int MaxSelectorLength = 192;
    private const int MaxLabelLength = 63;

    public DnsTxtResponse QueryTxt(string domain, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException("DMARC signing keys are resolved asynchronously.");

    public async Task<DnsTxtResponse> QueryTxtAsync(string domain, CancellationToken cancellationToken = default) {
        string name = domain.TrimEnd('.');
        int separator = name.IndexOf(DomainKeySeparator, StringComparison.OrdinalIgnoreCase);
        if (separator < 0 ||
            !IsValidSelector(name[..separator]) ||
            !DmarcReportSourceVerifier.IsAllowedSigner(name[(separator + DomainKeySeparator.Length)..])) {
            return new DnsTxtResponse(DnsQueryStatus.NonExistentDomain);
        }

        IDnsQueryResponse answer = await dns.QueryAsync($"{name}.", QueryType.TXT, cancellationToken: cancellationToken);
        if (answer.HasError) {
            return new DnsTxtResponse(answer.Header.ResponseCode == DnsHeaderResponseCode.NotExistentDomain
                ? DnsQueryStatus.NonExistentDomain
                : DnsQueryStatus.TemporaryFailure);
        }

        TxtRecord[] records = [.. answer.Answers.TxtRecords().Take(2)];
        return records.Length == 1
            ? new DnsTxtResponse([string.Concat(records[0].Text)])
            : new DnsTxtResponse(DnsQueryStatus.Success);
    }

    private static bool IsValidSelector(string selector) =>
        selector.Length <= MaxSelectorLength &&
        selector.Split('.', StringSplitOptions.None).All(IsValidLabel);

    private static bool IsValidLabel(string label) =>
        label.Length is > 0 and <= MaxLabelLength &&
        char.IsAsciiLetterOrDigit(label[0]) &&
        char.IsAsciiLetterOrDigit(label[^1]) &&
        label.All(static character => char.IsAsciiLetterOrDigit(character) || character == '-');
}
