namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Theory]
    [InlineData("InventorySync barcode lookup tests", "Tests", "SearchByBarcodeQueryHandler.cs", "InventorySyncController.cs")]
    [InlineData("CatalogReader DataStore graph refresh snapshot tests", "Tests", "CatalogReader.cs", "DataStore.cs")]
    [InlineData("infra host collector job monitoring tests", "Tests", "host_collector.py", "test_job_monitoring.py")]
    [InlineData("InventorySync stock analysis history", "Any", "GetStockAnalysesQueryHandler.cs", "inventory-sync.facade.ts")]
    [InlineData("StockListFacade stock repeat navigation", "Any", "StockRepeater.cs", "navigation.service.ts")]
    [InlineData("Angular app routes navigation SSR", "Any", "navigation.service.ts", "server.ts")]
    public async Task SearchAsync_ReservesBoundedNavigationSpaceForMixedSubjects(
        string query, string changeType, string first, string second) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            WITH RECURSIVE nums(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM nums WHERE x < 24)
            INSERT INTO context_search
              SELECT 'code',x,'Modules/InventorySync/tests/InventorySyncStockJob'||x||'Tests.cs','other','csharp',
                'InventorySync barcode lookup tests stock analysis history graph refresh snapshot catalog reader data store host collector job monitoring',''
              FROM nums;
            WITH RECURSIVE nums(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM nums WHERE x < 24)
            INSERT INTO context_search
              SELECT 'code',x+100,'FoodDiary.Web.Client/stock-list-navigation-'||x||'.facade.ts','other','typescript',
                'StockListFacade stock analysis history repeat navigation angular app routes ssr',''
              FROM nums;
            INSERT INTO context_search VALUES
              ('code','handler','Modules/InventorySync/Application/Queries/SearchByBarcodeQueryHandler.cs','','csharp','Search By Barcode Query Handler',''),
              ('code','other','Modules/InventorySync/Application/Queries/SearchByArchivedBarcodeQueryHandler.cs','','csharp','Search By Archived Barcode Query Handler',''),
              ('code','controller','Modules/InventorySync/Presentation/InventorySyncController.cs','','csharp','InventorySync Controller',''),
              ('code','reader','Library/CatalogReader.cs','','csharp','CatalogReader',''),
              ('code','store','Library/DataStore.cs','','csharp','DataStore',''),
              ('code','script','infra/host_collector.py','','python','host collector',''),
              ('code','tests','infra/test_job_monitoring.py','','python','test job monitoring',''),
              ('code','history','Modules/InventorySync/Application/Queries/GetStockAnalysesQueryHandler.cs','','csharp','Get Stock Analyses Query Handler',''),
              ('code','repeat','Modules/Stock/Application/Services/StockRepeater.cs','','csharp','Stock Repeater',''),
              ('code','facade','FoodDiary.Web.Client/inventory-sync.facade.ts','','typescript','InventorySyncFacade',''),
              ('code','nav','FoodDiary.Web.Client/src/app/services/navigation.service.ts','','typescript','NavigationService',''),
              ('code','server','FoodDiary.Web.Client/src/server.ts','','typescript','reqHandler','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync(query, 20, changeType, module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        WikiContextSearchResult leading = await reader.SearchAsync(query, 6, changeType, module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        string[] paths = [.. result.Candidates.Select(item => item.Path)];
        string[] files = [.. paths.Take(10).Select(path => Path.GetFileName(path))];
        Assert.Multiple(
            () => Assert.Equal(20, paths.Distinct(StringComparer.Ordinal).Count()),
            () => Assert.Equal(leading.Candidates.Select(item => item.Path), paths.Take(6), StringComparer.Ordinal),
            () => Assert.Contains(first, files, StringComparer.Ordinal),
            () => Assert.Contains(second, files, StringComparer.Ordinal),
            () => Assert.DoesNotContain(result.Candidates, item =>
                item.Path.EndsWith("SearchByArchivedBarcodeQueryHandler.cs", StringComparison.Ordinal) &&
                item.Reasons.Contains("direct subject coverage", StringComparer.Ordinal)));
    }

    [Fact]
    public async Task SearchAsync_SeparatesFeaturePageStylesFromChildViewsAndUnrelatedPages() {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
              ('code','wanted','FoodDiary.Web.Client/src/app/features/inventory/pages/inventory-page/inventory-page.scss','','scss','',''),
              ('code','other','FoodDiary.Web.Client/src/app/features/admin/pages/inventory-page/inventory-page.scss','','scss','',''),
              ('code','child','FoodDiary.Web.Client/src/app/features/inventory/components/inventory-card/inventory-card.scss','','scss','',''),
              ('code','service','Modules/Inventory/Domain/InventoryStock.cs','','csharp','Inventory Stock','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync("Angular inventory stock styles", 10, "Any",
            module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        WikiContextSearchCandidate page = Assert.Single(result.Candidates, item =>
            item.Reasons.Contains("named component styles", StringComparer.Ordinal));
        Assert.Equal(1, page.Rank);
        Assert.Contains("/features/inventory/", page.Path, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SearchAsync_MixedIncidentsFindBothWorkerBodiesWithLoggingEvidence() {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
              ('code','intake','Services/Bot/ChatReceiver.cs','','csharp','ChatReceiver','Intake LogWarning'),
              ('code','delivery','Services/Queue/MessageWorker.cs','','csharp','MessageWorker','Dead Letter LogError'),
              ('code','unrelated','Services/Bot/ChatClient.cs','','csharp','ChatClient','chat polling LogWarning'),
              ('code','silent','Services/Queue/QueueClient.cs','','csharp','QueueClient','Dead Letter');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult result = await reader.SearchAsync("Chat polling failed Message queue dead letter", 10, "Any",
            module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        Assert.Equal(new[] { "Services/Bot/ChatReceiver.cs", "Services/Queue/MessageWorker.cs" },
            result.Candidates.Where(item => item.Reasons.Contains("diagnostic subjects with logging evidence", StringComparer.Ordinal))
                .Select(item => item.Path).Order(StringComparer.Ordinal), StringComparer.Ordinal);
    }
}
