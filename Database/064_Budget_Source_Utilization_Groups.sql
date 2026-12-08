USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER VIEW dbo.vw_BudgetSourceInvoiceUtilization AS
SELECT
 b.BudgetSourceId,
 b.BudgetType,
 b.ExternalId BudgetSource,
 CAST(N'P:' + CONVERT(nvarchar(20),bl.BudgetLineId) AS nvarchar(50)) DetailKey,
 CAST(N'Project' AS nvarchar(100)) DetailType,
 p.ProjectId,
 CAST(COALESCE(NULLIF(p.JiraKey,''),p.ProjectCode) AS nvarchar(100)) ProjectDisplayId,
 p.ProjectName,
 CAST(COALESCE(NULLIF(bl.PetReference,''),pet.Code) AS nvarchar(100)) DetailReference,
 CAST(bl.Cost AS decimal(19,2)) DetailBudget,
 bl.CamId,
 i.InvoiceId,
 i.InvoiceNumber,
 i.InvoiceStatus,
 i.InvoiceAmount,
 i.VendorName
FROM dbo.BudgetLines bl
JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId AND pet.Status='Approved'
JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId AND ISNULL(p.ProjectType,N'')<>N'OPEX Contract'
JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
LEFT JOIN dbo.Invoices i
 ON i.BudgetLineId=bl.BudgetLineId
 AND UPPER(LTRIM(RTRIM(ISNULL(i.InvoiceStatus,''))))<>'REJECTED'

UNION ALL

SELECT
 b.BudgetSourceId,
 b.BudgetType,
 b.ExternalId BudgetSource,
 CAST(N'C:' + CONVERT(nvarchar(20),p.ProjectId) AS nvarchar(50)) DetailKey,
 CAST(N'OPEX Contract' AS nvarchar(100)) DetailType,
 p.ProjectId,
 CAST(COALESCE(NULLIF(p.JiraKey,''),p.ProjectCode) AS nvarchar(100)) ProjectDisplayId,
 p.ProjectName,
 CAST(p.ContractNumber AS nvarchar(100)) DetailReference,
 CAST(ISNULL(p.ContractBudget,0) AS decimal(19,2)) DetailBudget,
 p.MemoCamId CamId,
 i.InvoiceId,
 i.InvoiceNumber,
 i.InvoiceStatus,
 i.InvoiceAmount,
 i.VendorName
FROM dbo.Projects p
JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
LEFT JOIN dbo.Invoices i
 ON i.ProjectId=p.ProjectId
 AND UPPER(LTRIM(RTRIM(ISNULL(i.InvoiceStatus,''))))<>'REJECTED'
WHERE p.ProjectType=N'OPEX Contract'

UNION ALL

SELECT
 b.BudgetSourceId,
 b.BudgetType,
 b.ExternalId BudgetSource,
 CAST(N'N:' + CONVERT(nvarchar(20),l.NonProjectOpexLineId) AS nvarchar(50)) DetailKey,
 CAST(N'Non-Project OPEX' AS nvarchar(100)) DetailType,
 CAST(NULL AS int) ProjectId,
 CAST(COALESCE(l.EpmId,N'Non-Project OPEX') AS nvarchar(100)) ProjectDisplayId,
 CAST(COALESCE(l.Initiative,N'')+N' - '+COALESCE(l.LineItem,N'')+N' - '+COALESCE(l.Vendor,N'') AS nvarchar(500)) ProjectName,
 CAST(COALESCE(NULLIF(l.InvoiceMemoNumber,''),NULLIF(l.MemoCamId,''),l.InvoiceNumber) AS nvarchar(100)) DetailReference,
 CAST(COALESCE(l.BudgetApprovedAed,l.AmountApprovedAed,0) AS decimal(19,2)) DetailBudget,
 l.MemoCamId CamId,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' AND l.InvoiceAmountAed IS NOT NULL THEN l.NonProjectOpexLineId END InvoiceId,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceNumber END InvoiceNumber,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceStatus END InvoiceStatus,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceAmountAed END InvoiceAmount,
 l.Vendor VendorName
FROM dbo.NonProjectOpexLines l
JOIN dbo.BudgetSources b ON b.BudgetType='OPEX' AND b.ExternalId=l.OpexReference;
GO
