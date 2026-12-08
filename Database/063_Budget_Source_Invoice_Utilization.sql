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
 i.InvoiceId,
 p.ProjectId,
 p.ProjectType,
 COALESCE(NULLIF(p.JiraKey,''),p.ProjectCode) ProjectDisplayId,
 p.ProjectName,
 CAST(COALESCE(NULLIF(pet.Code,''),NULLIF(bl.PetReference,''),NULLIF(p.ContractNumber,'')) AS nvarchar(100)) PetReference,
 i.InvoiceNumber,
 i.InvoiceStatus,
 i.InvoiceAmount,
 i.VendorName
FROM dbo.Invoices i
LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId
LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
JOIN dbo.Projects p ON p.ProjectId=COALESCE(i.ProjectId,pet.ProjectId)
JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
WHERE UPPER(LTRIM(RTRIM(ISNULL(i.InvoiceStatus,''))))<>'REJECTED'

UNION ALL

SELECT
 b.BudgetSourceId,
 b.BudgetType,
 b.ExternalId BudgetSource,
 CAST(NULL AS int) InvoiceId,
 CAST(NULL AS int) ProjectId,
 CAST(N'Non-Project OPEX' AS nvarchar(100)) ProjectType,
 CAST(N'Non-Project OPEX' AS nvarchar(100)) ProjectDisplayId,
 COALESCE(l.Initiative,N'')+N' - '+COALESCE(l.LineItem,N'')+N' - '+COALESCE(l.Vendor,N'') ProjectName,
 CAST(COALESCE(NULLIF(l.InvoiceMemoNumber,''),NULLIF(l.MemoCamId,'')) AS nvarchar(100)) PetReference,
 l.InvoiceNumber,
 l.InvoiceStatus,
 l.InvoiceAmountAed InvoiceAmount,
 l.Vendor
FROM dbo.NonProjectOpexLines l
JOIN dbo.BudgetSources b ON b.BudgetType='OPEX' AND b.ExternalId=l.OpexReference
WHERE l.InvoiceAmountAed IS NOT NULL
 AND UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED';
GO
