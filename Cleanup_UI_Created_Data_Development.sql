-- One-time cleanup for a development/test database.
-- Select the target database in your SQL client, set the exact database name below,
-- review the preview counts and attachment names, then set @ApplyCleanup=1 to delete.
-- This does not delete portal users or role assignments.
-- Only BudgetSources marked "Manual entry" are removed; file-imported and legacy
-- sources are retained because their provenance cannot be safely inferred here.
SET XACT_ABORT ON;
SET NOCOUNT ON;

DECLARE @ExpectedDatabaseName sysname = N'REPLACE_WITH_EXACT_DEV_TEST_DATABASE_NAME';
DECLARE @ApplyCleanup bit = 0;

IF @ExpectedDatabaseName = N'REPLACE_WITH_EXACT_DEV_TEST_DATABASE_NAME'
    THROW 51000, 'Set @ExpectedDatabaseName to the exact development/test database name before running.', 1;
IF DB_NAME() <> @ExpectedDatabaseName
    THROW 51001, 'The selected database does not match @ExpectedDatabaseName. No data was changed.', 1;

IF OBJECT_ID(N'tempdb..#UiAudit') IS NOT NULL DROP TABLE #UiAudit;
IF OBJECT_ID(N'tempdb..#UiAttachments') IS NOT NULL DROP TABLE #UiAttachments;
IF OBJECT_ID(N'tempdb..#UiCurrencies') IS NOT NULL DROP TABLE #UiCurrencies;
IF OBJECT_ID(N'tempdb..#UiGlFunds') IS NOT NULL DROP TABLE #UiGlFunds;
IF OBJECT_ID(N'tempdb..#UiPlatforms') IS NOT NULL DROP TABLE #UiPlatforms;
IF OBJECT_ID(N'tempdb..#UiVendors') IS NOT NULL DROP TABLE #UiVendors;
IF OBJECT_ID(N'tempdb..#UiDelegations') IS NOT NULL DROP TABLE #UiDelegations;
IF OBJECT_ID(N'tempdb..#UiOpexBudgetHistory') IS NOT NULL DROP TABLE #UiOpexBudgetHistory;
IF OBJECT_ID(N'tempdb..#UiOpexBudgets') IS NOT NULL DROP TABLE #UiOpexBudgets;
IF OBJECT_ID(N'tempdb..#UiNonProjectLines') IS NOT NULL DROP TABLE #UiNonProjectLines;
IF OBJECT_ID(N'tempdb..#UiNonProjectBatches') IS NOT NULL DROP TABLE #UiNonProjectBatches;
IF OBJECT_ID(N'tempdb..#ManualBudgetSources') IS NOT NULL DROP TABLE #ManualBudgetSources;
IF OBJECT_ID(N'tempdb..#UiInvoices') IS NOT NULL DROP TABLE #UiInvoices;
IF OBJECT_ID(N'tempdb..#UiBudgetLines') IS NOT NULL DROP TABLE #UiBudgetLines;
IF OBJECT_ID(N'tempdb..#UiSpendItems') IS NOT NULL DROP TABLE #UiSpendItems;
IF OBJECT_ID(N'tempdb..#UiPets') IS NOT NULL DROP TABLE #UiPets;
IF OBJECT_ID(N'tempdb..#UiProjects') IS NOT NULL DROP TABLE #UiProjects;

BEGIN TRY
    BEGIN TRANSACTION;

    -- DFM.OfflineSync writes JiraIssues/JiraIssueFields/JiraSyncLog; those tables are preserved.
    -- DFM.DirectorySync writes Users; those rows and account data are preserved.
    SELECT ProjectId INTO #UiProjects FROM dbo.Projects;
    SELECT PetId INTO #UiPets FROM dbo.PETRequests WHERE ProjectId IN (SELECT ProjectId FROM #UiProjects);
    SELECT SpendItemId INTO #UiSpendItems FROM dbo.SpendItems WHERE PetId IN (SELECT PetId FROM #UiPets);
    SELECT BudgetLineId INTO #UiBudgetLines FROM dbo.BudgetLines WHERE PetId IN (SELECT PetId FROM #UiPets);
    SELECT InvoiceId INTO #UiInvoices
    FROM dbo.Invoices
    WHERE ProjectId IN (SELECT ProjectId FROM #UiProjects)
       OR BudgetLineId IN (SELECT BudgetLineId FROM #UiBudgetLines);
    SELECT BudgetSourceId INTO #ManualBudgetSources
    FROM dbo.BudgetSources
    WHERE UPPER(LTRIM(RTRIM(ISNULL(SourceFile, '')))) = N'MANUAL ENTRY';
    SELECT NonProjectOpexBatchId INTO #UiNonProjectBatches FROM dbo.NonProjectOpexBatches;
    SELECT NonProjectOpexLineId INTO #UiNonProjectLines
    FROM dbo.NonProjectOpexLines
    WHERE NonProjectOpexBatchId IN (SELECT NonProjectOpexBatchId FROM #UiNonProjectBatches);
    SELECT OpexContractBudgetId INTO #UiOpexBudgets
    FROM dbo.OpexContractBudgets
    WHERE ProjectId IN (SELECT ProjectId FROM #UiProjects);
    SELECT BudgetHistoryId INTO #UiOpexBudgetHistory
    FROM dbo.OpexContractBudgetHistory
    WHERE ProjectId IN (SELECT ProjectId FROM #UiProjects);
    SELECT DelegationId INTO #UiDelegations FROM dbo.UserDelegations;
    SELECT VendorId INTO #UiVendors FROM dbo.Vendors;
    SELECT PlatformId INTO #UiPlatforms FROM dbo.Platforms;
    SELECT GLFundId INTO #UiGlFunds FROM dbo.GLFunds;
    SELECT CurrencyID INTO #UiCurrencies
    FROM dbo.Currencies
    WHERE UPPER(Code) NOT IN (N'AED', N'USD', N'EUR', N'GBP', N'INR', N'SAR');
    SELECT AttachmentId,StoredName INTO #UiAttachments FROM dbo.Attachments;
    SELECT a.AuditLogId INTO #UiAudit
    FROM dbo.AuditLog a
    WHERE (a.EntityType = N'Project' AND a.EntityId IN (SELECT ProjectId FROM #UiProjects))
       OR (a.EntityType IN (N'PETRequest', N'PET') AND a.EntityId IN (SELECT PetId FROM #UiPets))
       OR (a.EntityType = N'SpendItem' AND a.EntityId IN (SELECT SpendItemId FROM #UiSpendItems))
       OR (a.EntityType = N'BudgetLine' AND a.EntityId IN (SELECT BudgetLineId FROM #UiBudgetLines))
       OR (a.EntityType = N'Invoice' AND a.EntityId IN (SELECT InvoiceId FROM #UiInvoices))
       OR (a.EntityType = N'BudgetSource' AND
           (a.EntityId IN (SELECT BudgetSourceId FROM #ManualBudgetSources)
            OR (a.EntityId IS NULL AND a.ActionName = N'CsvSync' AND a.Detail LIKE N'Manual entry:%')))
       OR (a.EntityType = N'NonProjectOpexBatch' AND a.EntityId IN (SELECT NonProjectOpexBatchId FROM #UiNonProjectBatches))
       OR (a.EntityType = N'NonProjectOpexLine' AND a.EntityId IN (SELECT NonProjectOpexLineId FROM #UiNonProjectLines))
       OR (a.EntityType = N'Delegation' AND a.EntityId IN (SELECT DelegationId FROM #UiDelegations))
       OR (a.EntityType = N'Vendor' AND a.EntityId IN (SELECT VendorId FROM #UiVendors))
       OR (a.EntityType = N'Platform' AND a.EntityId IN (SELECT PlatformId FROM #UiPlatforms))
       OR (a.EntityType = N'GLFund' AND a.EntityId IN (SELECT GLFundId FROM #UiGlFunds))
       OR (a.EntityType = N'Currency' AND a.EntityId IN (SELECT CurrencyID FROM #UiCurrencies));

    IF @ApplyCleanup = 0
    BEGIN
        SELECT Entity, RowsToDelete
        FROM (
            SELECT N'Projects (UI registrations, including JIRA-linked registrations)' Entity, COUNT_BIG(*) RowsToDelete FROM #UiProjects
            UNION ALL SELECT N'PET requests', COUNT_BIG(*) FROM #UiPets
            UNION ALL SELECT N'Spend items', COUNT_BIG(*) FROM #UiSpendItems
            UNION ALL SELECT N'Budget lines', COUNT_BIG(*) FROM #UiBudgetLines
            UNION ALL SELECT N'Invoices', COUNT_BIG(*) FROM #UiInvoices
            UNION ALL SELECT N'Attachments', COUNT_BIG(*) FROM #UiAttachments
            UNION ALL SELECT N'Audit entries related to selected UI data', COUNT_BIG(*) FROM #UiAudit
            UNION ALL SELECT N'Non-project OPEX batches', COUNT_BIG(*) FROM #UiNonProjectBatches
            UNION ALL SELECT N'Non-project OPEX lines', COUNT_BIG(*) FROM #UiNonProjectLines
            UNION ALL SELECT N'OPEX contract annual budgets', COUNT_BIG(*) FROM #UiOpexBudgets
            UNION ALL SELECT N'OPEX contract budget history', COUNT_BIG(*) FROM #UiOpexBudgetHistory
            UNION ALL SELECT N'User delegations', COUNT_BIG(*) FROM #UiDelegations
            UNION ALL SELECT N'Vendors', COUNT_BIG(*) FROM #UiVendors
            UNION ALL SELECT N'Platforms', COUNT_BIG(*) FROM #UiPlatforms
            UNION ALL SELECT N'GL funds', COUNT_BIG(*) FROM #UiGlFunds
            UNION ALL SELECT N'Custom currencies (seed currencies retained)', COUNT_BIG(*) FROM #UiCurrencies
            UNION ALL SELECT N'Manual-entry budget sources', COUNT_BIG(*) FROM #ManualBudgetSources
            UNION ALL SELECT N'Imported/legacy budget sources preserved', COUNT_BIG(*) FROM dbo.BudgetSources
                WHERE UPPER(LTRIM(RTRIM(ISNULL(SourceFile, '')))) <> N'MANUAL ENTRY'
            UNION ALL SELECT N'Portal user accounts preserved', COUNT_BIG(*) FROM dbo.Users
            UNION ALL SELECT N'OfflineSync Jira issues preserved', COUNT_BIG(*) FROM dbo.JiraIssues
        ) counts
        ORDER BY Entity;

        SELECT AttachmentId, StoredName
        FROM #UiAttachments
        ORDER BY AttachmentId;

        SELECT N'PREVIEW ONLY - no rows were deleted.' Result;
        COMMIT TRANSACTION;
        RETURN;
    END;

    DELETE FROM dbo.AuditLog WHERE AuditLogId IN (SELECT AuditLogId FROM #UiAudit);
    DELETE FROM dbo.Attachments;
    DELETE FROM dbo.Invoices WHERE InvoiceId IN (SELECT InvoiceId FROM #UiInvoices);
    DELETE link
    FROM dbo.BudgetLineSpendItems link
    WHERE link.BudgetLineId IN (SELECT BudgetLineId FROM #UiBudgetLines)
       OR link.SpendItemId IN (SELECT SpendItemId FROM #UiSpendItems);
    DELETE FROM dbo.BudgetLines WHERE BudgetLineId IN (SELECT BudgetLineId FROM #UiBudgetLines);
    DELETE FROM dbo.SpendItems WHERE SpendItemId IN (SELECT SpendItemId FROM #UiSpendItems);
    DELETE FROM dbo.WorkflowHistory WHERE PetId IN (SELECT PetId FROM #UiPets);
    DELETE FROM dbo.PETRequests WHERE PetId IN (SELECT PetId FROM #UiPets);
    DELETE FROM dbo.OpexContractBudgetHistory WHERE BudgetHistoryId IN (SELECT BudgetHistoryId FROM #UiOpexBudgetHistory);
    DELETE FROM dbo.OpexContractBudgets WHERE OpexContractBudgetId IN (SELECT OpexContractBudgetId FROM #UiOpexBudgets);
    DELETE FROM dbo.Projects WHERE ProjectId IN (SELECT ProjectId FROM #UiProjects);
    DELETE FROM dbo.NonProjectOpexLines WHERE NonProjectOpexLineId IN (SELECT NonProjectOpexLineId FROM #UiNonProjectLines);
    DELETE FROM dbo.NonProjectOpexBatches WHERE NonProjectOpexBatchId IN (SELECT NonProjectOpexBatchId FROM #UiNonProjectBatches);
    DELETE FROM dbo.UserDelegations WHERE DelegationId IN (SELECT DelegationId FROM #UiDelegations);
    DELETE FROM dbo.GLFunds WHERE GLFundId IN (SELECT GLFundId FROM #UiGlFunds);
    DELETE FROM dbo.Platforms WHERE PlatformId IN (SELECT PlatformId FROM #UiPlatforms);
    DELETE FROM dbo.Vendors WHERE VendorId IN (SELECT VendorId FROM #UiVendors);
    DELETE FROM dbo.BudgetSources WHERE BudgetSourceId IN (SELECT BudgetSourceId FROM #ManualBudgetSources);
    DELETE FROM dbo.Currencies WHERE CurrencyID IN (SELECT CurrencyID FROM #UiCurrencies);

    COMMIT TRANSACTION;
    SELECT N'Cleanup committed. Synced Jira data, DirectorySync users, imported budget sources, and seeded currencies were preserved.' Result;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
