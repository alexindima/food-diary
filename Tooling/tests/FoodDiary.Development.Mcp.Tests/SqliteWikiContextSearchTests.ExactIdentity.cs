using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Theory]
    [InlineData("read stock item", "Backend", "GetStockItemsQueryHandler.cs")]
    [InlineData("fetch stock item details", "Any", "GetStockItemByIdQueryHandler.cs")]
    [InlineData("read archived stock items", "Backend", "GetArchivedStockItemsQueryHandler.cs")]
    [InlineData("write stock item", "Backend", null)]
    [InlineData("read stock item", "Frontend", null)]
    public async Task SearchAsync_RecognizesCompleteReadSubjects(string query, string changeType, string? expected) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','archive','Modules/Stock/Application/Queries/GetArchivedStockItemsQueryHandler.cs','','csharp','Get Archived Stock Items',''),
                ('code','preview','Modules/Stock/Application/Queries/PreviewStockItemQueryHandler.cs','','csharp','Preview Stock Item',''),
                ('code','item','Modules/Stock/Application/Queries/GetStockItemByIdQueryHandler.cs','','csharp','Get Stock Item By Id',''),
                ('code','items','Modules/Stock/Application/Queries/GetStockItemsQueryHandler.cs','','csharp','Get Stock Items',''),
                ('code','other','Modules/Stock/Infrastructure/GetStockItemsQueryHandler.cs','','csharp','Get Stock Items','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 10, changeType, module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(result.Candidates);
        const string reason = "complete query subject";
        if (expected is null) {
            Assert.DoesNotContain(result.Candidates, candidate => candidate.Reasons.Contains(reason, StringComparer.Ordinal));
            return;
        }
        WikiContextSearchCandidate first = result.Candidates[0];
        Assert.Equal($"Modules/Stock/Application/Queries/{expected}", first.Path);
        Assert.Contains(reason, first.Reasons, StringComparer.Ordinal);
        Assert.DoesNotContain(result.Candidates, candidate =>
            (candidate.Path.Contains("/Infrastructure/", StringComparison.Ordinal) || candidate.Path.Contains("Preview", StringComparison.Ordinal)) &&
            candidate.Reasons.Contains(reason, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("client smoke test", "FoodDiary.Web.Client/e2e/client-smoke/client-smoke.spec.ts", "named frontend test")]
    [InlineData("интеграционные тесты маршрутов Angular", "FoodDiary.Web.Client/src/app/app.routes.integration.spec.ts", "named frontend test")]
    [InlineData("Invite form tests", "FoodDiary.Web.Client/components/invite/invite-form/invite-form.spec.ts", "named frontend test")]
    [InlineData("Invite form HTML template", "FoodDiary.Web.Client/components/invite/invite-form/invite-form.html", "named frontend view")]
    [InlineData("Invite form styles", "FoodDiary.Web.Client/components/invite/invite-form/invite-form.scss", "named component styles")]
    [InlineData("Где стили InviteFormComponent?", "FoodDiary.Web.Client/components/invite/invite-form/invite-form.scss", "named component styles")]
    [InlineData("Где стили скелетона карточки питания?", "FoodDiary.Web.Client/nutrition-card/nutrition-card-skeleton.scss", "named component styles")]
    [InlineData("stock chart layout scss", "FoodDiary.Web.Client/stock-chart/_stock-chart-layout.scss", "named component styles")]
    [InlineData("Invite form Angular", "FoodDiary.Web.Client/components/invite/invite-form/invite-form.ts", "named frontend view")]
    [InlineData("dashboard invite input bar", "FoodDiary.Web.Client/components/invite/invite-input-bar.html", "named frontend view")]
    [InlineData("панель ввода invite", "FoodDiary.Web.Client/components/invite/invite-input-bar.html", "named frontend view")]
    [InlineData("invite quota rollout", "Modules/Invites/Application/InviteQuotaOptions.cs", "named feature activation options")]
    [InlineData("Playwright invite e2e", "FoodDiary.Web.Client/e2e/client-smoke/invite.spec.ts", "requested artifact kind")]
    [InlineData("GitHub Actions publish workflow", ".github/workflows/publish.yml", "requested artifact kind")]
    [InlineData("sample Dockerfile", "FoodDiary.Sample/Dockerfile", "requested artifact kind")]
    [InlineData("release readiness script", "scripts/deploy/release_readiness.py", "complete script identity")]
    [InlineData("InviteComponent InviteFormComponent", "FoodDiary.Web.Client/components/invite/invite.ts", "named TypeScript source")]
    [InlineData("angular invite form", "FoodDiary.Web.Client/components/invite/invite.ts", "named component directory")]
    public async Task SearchAsync_ArtifactsMatchOnlyTheRequestedSourceKind(string query, string path, string reason) {
        SeedArtifactSources();
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync(query, 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");

        WikiContextSearchCandidate item = Assert.Single(found.Candidates, candidate =>
            string.Equals(candidate.Path, path, StringComparison.Ordinal));
        Assert.Contains(reason, item.Reasons, StringComparer.Ordinal);
        Assert.Contains(item, found.Candidates.Take(2));
    }

    [Theory]
    [InlineData("invite monthly trend card styles")]
    [InlineData("invite trends styles")]
    [InlineData("отступы invite monthly trend card")]
    [InlineData("InviteMonthlyTrendCardComponent padding")]
    public async Task SearchAsync_StylesKeepTheNamedComponentAheadOfCloselyRelatedChildren(string query) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','parent','FoodDiary.Web.Client/invite-monthly-trend-card/invite-monthly-trend-card.scss','','scss','',''),
                ('code','child','FoodDiary.Web.Client/invite-monthly-trend-card/invite-trend-details.scss','','scss','',''),
                ('code','remote','FoodDiary.Web.Client/other-card/invite-trend-details.scss','','scss','',''),
                ('code','unrelated','FoodDiary.Web.Client/invite-monthly-trend-card/invite-trend-details-editor.scss','','scss','',''),
                ('code','view','FoodDiary.Web.Client/invite-monthly-trend-card/invite-monthly-trend-card.html','','html','','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync(
            query, 5, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.EndsWith("/invite-monthly-trend-card.scss", result.Candidates[0].Path, StringComparison.Ordinal);
        WikiContextSearchCandidate related = Assert.Single(result.Candidates.Skip(1),
            item => item.Reasons.Contains("related component styles", StringComparer.Ordinal));
        Assert.Equal("FoodDiary.Web.Client/invite-monthly-trend-card/invite-trend-details.scss", related.Path);
        Assert.Equal(related, result.Candidates[1]);

        WikiContextSearchResult templates = await reader.SearchAsync(
            "invite monthly trend card template", 5, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        Assert.DoesNotContain(templates.Candidates, item => item.Reasons.Contains("related component styles", StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("Invite form styles", "named frontend view")]
    [InlineData("Invite form tests", "named frontend view")]
    [InlineData("Invite form template", "named frontend test")]
    [InlineData("InviteFormComponent template", "named component styles")]
    [InlineData("Invite form tests", "named component styles")]
    [InlineData("invite input bar styles", "named frontend view")]
    [InlineData("invite input bar component", "named frontend view")]
    [InlineData("invite input bar tests", "named frontend view")]
    [InlineData("invite input bar service", "named frontend view")]
    [InlineData("invite-input-bar.ts", "named frontend view")]
    [InlineData("invite input", "named frontend view")]
    [InlineData("invite rollout", "named feature activation options")]
    [InlineData("invite quota rollout tests", "named feature activation options")]
    [InlineData("invite quota rollout docs", "named feature activation options")]
    [InlineData("auth service", "named frontend view")]
    [InlineData("authentication service tests", "named frontend test")]
    [InlineData("Playwright invite fixtures", "requested artifact kind")]
    [InlineData("e2e invite config", "requested artifact kind")]
    [InlineData("publish workflow docs", "requested artifact kind")]
    [InlineData("release readiness tests", "complete script identity")]
    [InlineData("angular invite form html template", "named component directory")]
    public async Task SearchAsync_HelpersAndTestsDoNotRequestTheExecutableSource(string query, string reason) {
        SeedArtifactSources();
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync(query, 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(found.Candidates);
        Assert.DoesNotContain(found.Candidates, item => item.Reasons.Contains(reason, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("InviteEditorDialogComponent", "ts", "named TypeScript source")]
    [InlineData("Где шаблон «InviteEditorDialogComponent»?", "html", "named component template")]
    [InlineData("InviteEditorDrawerComponent template", "html", "related dialog template")]
    [InlineData("InviteEditorDrawerComponent", "ts", "related dialog source")]
    public async Task SearchAsync_ComponentSelectsItsOwnViewAndKeepsTheSibling(string query, string extension, string reason) {
        SeedArtifactSources();
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync(query, 2, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");

        const string owner = "FoodDiary.Web.Client/dialogs/invite-editor";
        Assert.Equal($"{owner}.{extension}", result.Candidates[0].Path);
        Assert.Contains(reason, result.Candidates[0].Reasons, StringComparer.Ordinal);
        Assert.Equal(extension is "ts" ? $"{owner}.html" : $"{owner}.ts", result.Candidates[1].Path);
    }

    [Theory]
    [InlineData("InviteEditorDialogComponent tests", "named component template")]
    [InlineData("InviteEditorDialogComponent styles", "named component template")]
    [InlineData("InviteFormDrawerComponent template", "related dialog template")]
    [InlineData("InviteEditorDrawerComponent.spec.ts", "related dialog source")]
    public async Task SearchAsync_SiblingInferenceHonorsArtifactIntentAndExactDrawers(string query, string excludedReason) {
        SeedArtifactSources();
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync(query, 20, "Frontend", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(result.Candidates);
        Assert.DoesNotContain(result.Candidates, item => item.Reasons.Contains(excludedReason, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("Stock intake paused TransportException mail broker", "diagnostic subjects with logging evidence", "InboundWorker.cs")]
    [InlineData("Stock page StockFacade GetStockQueryHandler", "named TypeScript source", "stock.facade.ts")]
    [InlineData("GetStockQueryHandler stock trends chart", "chart facade in named query module", "stock.facade.ts")]
    [InlineData("Stock intake scheduled mail broker", "diagnostic subjects with logging evidence", null)]
    [InlineData("Stock intake paused tests", "diagnostic subjects with logging evidence", null)]
    [InlineData("GetStockQueryHandler stock trends", "chart facade in named query module", null)]
    [InlineData("GetUnknownQueryHandler stock chart", "chart facade in named query module", null)]
    [InlineData("StockFacade template", "named TypeScript source", null)]
    public async Task SearchAsync_MixedSubjectsRequireLocalEvidence(string query, string reason, string? expectedFile) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','handler','Modules/Stock/Application/Queries/GetStock/GetStockQueryHandler.cs','','csharp','GetStockQueryHandler',''),
                ('code','facade','FoodDiary.Web.Client/features/stock/stock.facade.ts','','typescript','StockFacade Stock Facade',''),
                ('code','consumer','FoodDiary.Web.Client/features/map/stock.facade.ts','','typescript','MapFacade' || char(10) || 'StockFacade',''),
                ('code','other','FoodDiary.Web.Client/features/map/map.facade.ts','','typescript','MapFacade Map Facade',''),
                ('code','worker','Services/InboundWorker.cs','','csharp','InboundWorker','Stock Intake LogWarning'),
                ('code','helper','Services/Scheduler.cs','','csharp','Scheduler','Stock Intake'),
                ('code','sender','Services/OutboundWorker.cs','','csharp','OutboundWorker','Stock Shipping LogError'),
                ('code','test','Services/tests/WorkerTests.cs','','csharp','WorkerTests','Stock Intake LogWarning');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 10, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        Assert.NotEmpty(result.Candidates);
        if (expectedFile is null) {
            Assert.DoesNotContain(result.Candidates, item => item.Reasons.Contains(reason, StringComparer.Ordinal));
            return;
        }
        WikiContextSearchCandidate owner = Assert.Single(result.Candidates, item => item.Reasons.Contains(reason, StringComparer.Ordinal));
        Assert.Equal(expectedFile, Path.GetFileName(owner.Path));
        Assert.DoesNotContain("/map/", owner.Path, StringComparison.Ordinal);
        Assert.Contains(owner, result.Candidates.Take(2));
    }

    [Fact]
    public async Task SearchAsync_ListedAngularSiblingsRetainRequestedOrder() {
        SeedArtifactSources();
        WikiContextSearchResult found = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            "invite-form.scss, invite-form.html invite-form.ts", 3, "Frontend", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.Equal(["invite-form.scss", "invite-form.html", "invite-form.ts"],
            found.Candidates.Select(item => Path.GetFileName(item.Path)), StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("InviteBoxComponent consumers")]
    [InlineData("где используется fd-invite-box")]
    public async Task SearchAsync_ConsumerLookupRequiresTheExactIndexedContract(string query) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','owner','FoodDiary.Web.Client/invite-box.ts','','typescript','InviteBoxComponent',''),
                ('code','reference','FoodDiary.Web.Client/reference.html','','html','','InviteBoxComponent fd-invite-box'),
                ('query-document','consumer','FoodDiary.Web.Client/profile.html','','frontend-contracts','consumer:InviteBoxComponent:profile',
                    '{"selector":"fd-invite-box","componentPath":"invite-box.ts"}'),
                ('query-document','reordered','FoodDiary.Web.Client/account.html','','frontend-contracts','consumer:InviteBoxComponent:account',
                    '{"componentPath":"invite-box.ts","selector":"fd-invite-box"} normalized text'),
                ('query-document','other','FoodDiary.Web.Client/admin.html','','frontend-contracts','consumer:InviteBoxActionsComponent:admin',
                    '{"selector":"fd-invite-box-actions","componentPath":"invite-box-actions.ts"}');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        WikiContextSearchResult found = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 4, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        WikiContextSearchCandidate[] consumers = [.. found.Candidates.Where(
            item => item.Reasons.Contains("indexed component consumer", StringComparer.Ordinal))];
        Assert.Equal(["FoodDiary.Web.Client/account.html", "FoodDiary.Web.Client/profile.html"],
            consumers.Select(item => item.Path).Order(StringComparer.Ordinal), StringComparer.Ordinal);
        Assert.Equal(consumers, found.Candidates.Take(2));
    }

    private void SeedArtifactSources() => ExecuteBatchFixtureSql("""
        DELETE FROM context_search;
        DELETE FROM context_search_identity;
        INSERT INTO context_search VALUES
            ('code','fixture','FoodDiary.Web.Client/e2e/support/invite-fixtures.ts','','typescript','invite','playwright invite e2e'),
            ('code','auth-service','FoodDiary.Web.Client/services/auth.service.ts','','typescript','auth','authentication service'),
            ('code','auth-tests','FoodDiary.Web.Client/services/auth.service.spec.ts','','typescript','auth','authentication service tests'),
            ('code','spec','FoodDiary.Web.Client/e2e/client-smoke/invite.spec.ts','','typescript','',''),
            ('code','smoke','FoodDiary.Web.Client/e2e/client-smoke/client-smoke.spec.ts','','typescript','',''),
            ('code','config','FoodDiary.Web.Client/playwright.client.smoke.config.ts','','typescript','',''),
            ('code','integration','FoodDiary.Web.Client/src/app/app.routes.integration.spec.ts','','typescript','',''),
            ('code','form-tests','FoodDiary.Web.Client/components/invite/invite-form/invite-form.spec.ts','','typescript','',''),
            ('code','form-template','FoodDiary.Web.Client/components/invite/invite-form/invite-form.html','','html','',''),
            ('code','form-style','FoodDiary.Web.Client/components/invite/invite-form/invite-form.scss','','scss','',''),
            ('code','skeleton','FoodDiary.Web.Client/nutrition-card/nutrition-card-skeleton.scss','','scss','',''),
            ('code','partial','FoodDiary.Web.Client/stock-chart/_stock-chart-layout.scss','','scss','',''),
            ('code','input-template','FoodDiary.Web.Client/components/invite/invite-input-bar.html','','html','',''),
            ('code','input','FoodDiary.Web.Client/components/invite/invite-input-bar.ts','','typescript','InviteInputBarComponent',''),
            ('code','quota','Modules/Invites/Application/InviteQuotaOptions.cs','','csharp','InviteQuotaOptions',''),
            ('code','view','FoodDiary.Web.Client/components/invite/invite.ts','','typescript','InviteComponent',''),
            ('code','form','FoodDiary.Web.Client/components/invite/invite-form/invite-form.ts','','typescript','InviteFormComponent',''),
            ('code','editor','FoodDiary.Web.Client/dialogs/invite-editor.ts','','typescript','InviteEditorDialogComponent',''),
            ('code','editor-html','FoodDiary.Web.Client/dialogs/invite-editor.html','','html','',''),
            ('code','consumer','FoodDiary.Web.Client/pages/invite-editor.ts','','typescript','InvitePageComponent' || char(10) || 'InviteEditorDialogComponent',''),
            ('code','consumer-html','FoodDiary.Web.Client/pages/invite-editor.html','','html','',''),
            ('code','drawer','FoodDiary.Web.Client/drawers/invite-form-drawer.ts','','typescript','InviteFormDrawerComponent',''),
            ('code','dialog','FoodDiary.Web.Client/dialogs/invite-form-dialog.ts','','typescript','InviteFormDialogComponent',''),
            ('code','dialog-html','FoodDiary.Web.Client/dialogs/invite-form-dialog.html','','html','',''),
            ('code','workflow','.github/workflows/publish.yml','','yaml','',''),
            ('code','hub','FoodDiary.Sample/PublishHub.cs','','csharp','PublishHub','publish workflow'),
            ('code','docker','FoodDiary.Sample/Dockerfile','','dockerfile','build',''),
            ('code','docker-test','Tests/DockerfileTests.cs','','csharp','DockerfileTests','Sample Dockerfile'),
            ('code','script','scripts/deploy/release_readiness.py','','python','check_readiness',''),
            ('code','test','scripts/deploy/test_release_readiness.py','','python','test_readiness','');
        INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
        """);

    [Fact]
    public async Task SearchAsync_NamedInterfaceAndMembersRequireDeclarationsInTheOwningModule() {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','port','Modules/Stock/Application.Abstractions/IStockWriter.cs','','csharp','IStockWriter SetState GetActiveAsync',''),
                ('code','owner','Modules/Stock/Infrastructure/StockStore.cs','','csharp','StockStore SetState GetActiveAsync',''),
                ('code','foreign','Modules/Catalog/Infrastructure/CatalogStore.cs','','csharp','CatalogStore SetState GetActiveAsync',''),
                ('code','double','Modules/Stock/tests/StockTests.cs','','csharp','StockTests SetState GetActiveAsync',''),
                ('code','partial','Modules/Stock/Infrastructure/StockView.cs','','csharp','StockView SetState' || char(10) || 'GetActiveAsync','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync("IStockWriter SetState GetActiveAsync", 10, "Any",
            module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.Equal(5, found.Candidates.Count);
        Assert.Equal("Modules/Stock/Infrastructure/StockStore.cs", found.Candidates[0].Path);
        Assert.Equal("Modules/Stock/Application.Abstractions/IStockWriter.cs", found.Candidates[1].Path);
        Assert.True(found.Candidates[0].Ambiguous);
        Assert.Single(found.Candidates, item => item.Reasons.Contains("declared members in named interface module", StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("Any", null, true)]
    [InlineData("Tests", null, false)]
    [InlineData("Any", "Modules/Catalog", false)]
    public async Task SearchAsync_ExplicitSourceListRespectsScopeAndTestIntent(string changeType, string? scope, bool promote) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','stock','Modules/Stock/Infrastructure/StockStore.cs','','csharp','StockStore',''),
                ('code','quota','Modules/Stock/Infrastructure/QuotaRepository.cs','','csharp','QuotaRepository',''),
                ('code','cleanup','Modules/Catalog/Infrastructure/ImageCleanupJob.cs','','csharp','ImageCleanupJob',''),
                ('code','tests','Modules/Stock/tests/StockStoreTests.cs','','csharp','StockStoreTests','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync("StockStore QuotaRepository image cleanup", 10, changeType,
            module: null, scopePaths: scope is null ? null : [scope], CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(found.Candidates);
        Assert.Equal(promote ? 2 : 0, found.Candidates.Count(item =>
            item.Reasons.Contains("explicit source in identifier list", StringComparer.Ordinal)));
        if (promote) {
            Assert.Equal("Modules/Stock/Infrastructure/StockStore.cs", found.Candidates[0].Path);
            Assert.Equal("Modules/Stock/Infrastructure/QuotaRepository.cs", found.Candidates[1].Path);
        }
    }

    [Theory]
    [InlineData("UsageReader.ReadAsync")]
    [InlineData("UsageReader ReadAsync")]
    [InlineData("UsageReader.ReadAsync()")]
    public async Task SearchAsync_PrefersFileDeclaringTheRequestedMember(string query) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','other','A/UsageReader.cs','other','csharp','UsageReader','ReadAsync'),
                ('code','wanted','B/UsageReader.cs','wanted','csharp','UsageReader ReadAsync','UsageReader'),
                ('code','test','Tests/UsageReaderTests.cs','test','csharp','ReadAsync','UsageReader');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync(query, 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        Assert.Equal("B/UsageReader.cs", found.Candidates[0].Path);
        Assert.Contains("file and declared member", found.Candidates[0].Reasons, StringComparer.Ordinal);
        Assert.Equal(2, found.Candidates[0].SameNameCandidateCount);
        Assert.Contains("file in member lookup", found.Candidates[1].Reasons, StringComparer.Ordinal);
    }

    [Fact]
    public async Task SearchAsync_ExactDeclaredFunctionOutranksRelatedFileNamesAsync() {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','function','.llm-wiki/tools/code-graph-maintenance.mjs','function','typescript','repairWikiReferences repair Wiki References','repair wiki references'),
                ('code','related','.llm-wiki/tools/Manage-LlmWikiRepairLearning.ps1','related','powershell','','repairWikiReferences repair wiki references');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "repairWikiReferences", 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal(".llm-wiki/tools/code-graph-maintenance.mjs", result.Candidates[0].Path),
            () => Assert.Contains("exact declared symbol identity", result.Candidates[0].Reasons, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("RefreshTokenCommandHandlerTests")]
    [InlineData("RefreshTokenCommandHandlerTests.cs")]
    [InlineData("Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs")]
    public async Task SearchAsync_ExactTestIdentityWinsWithoutChangeTypeAsync(string query) {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','handler','Modules/Identity/Application/RefreshTokenCommandHandler.cs','handler','csharp','RefreshTokenCommandHandler','refresh token command handler'),
                ('code','test','Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs','test','csharp','RefreshTokenCommandHandlerTests','refresh token command handler tests');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            query, 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal("Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs", result.Candidates[0].Path),
            () => Assert.Equal("high", result.Candidates[0].Confidence),
            () => Assert.Contains("exact file identity", result.Candidates[0].Reasons, StringComparer.Ordinal));
    }

    [Fact]
    public async Task SearchAsync_SameNamedExactFilesRemainAmbiguousAsync() {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','first','Modules/First/Domain/TokenSession.cs','first','csharp','TokenSession','token session'),
                ('code','second','Modules/Second/Domain/TokenSession.cs','second','csharp','TokenSession','token session');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "TokenSession", 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal(2, result.Candidates.Count),
            () => Assert.All(result.Candidates, candidate => Assert.Equal("multiple-exact-identities", candidate.AmbiguityReason)),
            () => Assert.All(result.Candidates, candidate => Assert.Equal("low", candidate.Confidence)));
    }
}
