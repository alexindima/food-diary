using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Text;
using DnsClient;
using FoodDiary.MailInbox.Infrastructure.Services;
using MimeKit.Cryptography;

namespace FoodDiary.MailInbox.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class DmarcReportDnsKeyLocatorTests {
    [Theory]
    [InlineData("report.google.com")]
    [InlineData("report._domainkey.example.test")]
    [InlineData("bad_name._domainkey.google.com")]
    [InlineData("-name._domainkey.google.com")]
    [InlineData("report..test._domainkey.google.com")]
    public async Task QueryTxtAsync_RejectedNamesDoNotReachDns(string name) {
        using var server = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        DmarcReportDnsKeyLocator locator = CreateLocator(server);
        using var cancellation = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        Task<UdpReceiveResult> query = server.ReceiveAsync(cancellation.Token).AsTask();

        DnsTxtResponse result = await locator.QueryTxtAsync(name, cancellation.Token);
        await cancellation.CancelAsync();

        Assert.Equal(DnsQueryStatus.NonExistentDomain, result.Status);
        Assert.Empty(result.Records);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => query);
    }

    [Theory]
    [InlineData(0, 0, DnsQueryStatus.Success)]
    [InlineData(0, 1, DnsQueryStatus.Success)]
    [InlineData(0, 2, DnsQueryStatus.Success)]
    [InlineData(2, 0, DnsQueryStatus.TemporaryFailure)]
    [InlineData(3, 0, DnsQueryStatus.NonExistentDomain)]
    public async Task QueryTxtAsync_AcceptsOnlyOneTxtRecordAndPreservesDnsStatus(int responseCode, int recordCount, DnsQueryStatus expectedStatus) {
        using var server = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        DmarcReportDnsKeyLocator locator = CreateLocator(server);
        using var cancellation = new CancellationTokenSource(TimeSpan.FromSeconds(5));

        Task<DnsTxtResponse> lookup = locator.QueryTxtAsync("report-01.prod._domainkey.google.com.", cancellation.Token);
        UdpReceiveResult query = await server.ReceiveAsync(cancellation.Token);
        const string expectedQuestion = "\treport-01\u0004prod\n_domainkey\u0006google\u0003com\0\0\u0010\0\u0001";
        Assert.Equal(expectedQuestion, Encoding.ASCII.GetString(query.Buffer.AsSpan(12, expectedQuestion.Length)));
        byte[] reply = CreateReply(query.Buffer, responseCode, recordCount);
        await server.SendAsync(reply, query.RemoteEndPoint, cancellation.Token);
        DnsTxtResponse result = await lookup;

        Assert.Equal(expectedStatus, result.Status);
        if (recordCount == 1) {
            Assert.Equal("v=DKIM1; p=fixture", Assert.Single(result.Records));
        } else {
            Assert.Empty(result.Records);
        }
    }

    [Fact]
    public void QueryTxt_RequiresTheAsyncResolverContract() {
        using var server = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        IDnsResolver locator = CreateLocator(server);

        Assert.Throws<NotSupportedException>(() => locator.QueryTxt("report._domainkey.google.com"));
    }

    private static DmarcReportDnsKeyLocator CreateLocator(UdpClient server) => new(new LookupClient(
        new LookupClientOptions((IPEndPoint)server.Client.LocalEndPoint!) {
            Retries = 0,
            Timeout = TimeSpan.FromSeconds(5),
            UseCache = false,
            UseTcpFallback = false,
            ThrowDnsErrors = false,
        }));

    private static byte[] CreateReply(byte[] query, int responseCode, int recordCount) {
        // Echo the question and append TXT answers whose names point at its first label.
        int questionEnd = Array.IndexOf(query, (byte)0, 12) + 5;
        byte[] headerAndQuestion = query[..questionEnd];
        BinaryPrimitives.WriteUInt16BigEndian(headerAndQuestion.AsSpan(2), (ushort)(0x8180 | responseCode));
        BinaryPrimitives.WriteUInt16BigEndian(headerAndQuestion.AsSpan(6), (ushort)recordCount);
        headerAndQuestion.AsSpan(8, 4).Clear();

        byte[] fragments = [8, .. "v=DKIM1;"u8, 10, .. " p=fixture"u8];
        byte[] record = [0xc0, 0x0c, 0, 16, 0, 1, 0, 0, 0, 60, 0, (byte)fragments.Length, .. fragments];
        return [.. headerAndQuestion, .. Enumerable.Repeat(record, recordCount).SelectMany(static item => item)];
    }
}
