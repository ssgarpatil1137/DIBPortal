USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER VIEW dbo.vw_ManagementDashboard AS
WITH ApprovedUsage AS (
 SELECT p.BudgetType,
  SUM(CASE WHEN ISNULL(pet.RequestedAmount,0)>ISNULL(glFunding.Amount,0)
    THEN ISNULL(pet.RequestedAmount,0)-ISNULL(glFunding.Amount,0) ELSE 0 END) Amount
 FROM dbo.Projects p
 JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId
 OUTER APPLY (
  SELECT SUM(bl.Cost) Amount
  FROM dbo.BudgetLines bl
  WHERE bl.PetId=pet.PetId
   AND NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NOT NULL
   AND ISNULL(bl.Status,'Active')<>'Draft'
   AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
 ) glFunding
 WHERE pet.Status='Approved' AND p.Status<>'Draft'
 GROUP BY p.BudgetType
)
SELECT (SELECT COUNT(*) FROM dbo.Projects WHERE Status<>'Draft') ProjectsRegistered,
 (SELECT COUNT(*) FROM dbo.PETRequests WHERE Status='Approved') PetsApproved,
 (SELECT COUNT(*) FROM dbo.PETRequests WHERE Status IN('Pending Review','Pending Approval')) PetsOnTrack,
 (SELECT COUNT(*) FROM dbo.PETRequests WHERE Status='Rejected') PetsRejected,
 (SELECT COUNT(*) FROM dbo.Invoices WHERE InvoiceStatus<>'Draft') InvoicesRaised,
 (SELECT COUNT(*) FROM dbo.Invoices WHERE InvoiceStatus IN('Raised','Outstanding','Received','In Progress','Resubmitted')) InvoicesOutstanding,
 (SELECT COUNT(*) FROM dbo.Invoices WHERE InvoiceStatus IN('Settled','Paid')) InvoicesSettled,
 (SELECT ISNULL(SUM(Budget),0) FROM dbo.BudgetSources WHERE BudgetType='CAPEX') CapexBudget,
 ISNULL((SELECT Amount FROM ApprovedUsage WHERE BudgetType='CAPEX'),0) CapexUtilized,
 (SELECT ISNULL(SUM(Budget),0) FROM dbo.BudgetSources WHERE BudgetType='OPEX') OpexBudget,
 ISNULL((SELECT Amount FROM ApprovedUsage WHERE BudgetType='OPEX'),0)
    + ISNULL((SELECT SUM(AmountApprovedAed) FROM dbo.vw_NonProjectOpexUtilization),0) OpexUtilized;
GO

CREATE OR ALTER VIEW dbo.vw_CapexProjectUtilization AS
SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId BudgetSource,b.Description BudgetDescription,
 p.ProjectId,p.ProjectCode,p.ProjectName,pet.PetId,pet.Code PetCode,pet.Status PetStatus,
 CAST(CASE WHEN ISNULL(pet.RequestedAmount,0)>ISNULL(glFunding.Amount,0)
   THEN ISNULL(pet.RequestedAmount,0)-ISNULL(glFunding.Amount,0) ELSE 0 END AS decimal(19,2)) PetAmount,
 pet.ApprovedUtc,
 bl.BudgetLineId,bl.Vendor,bl.Justification,bl.Cost,bl.Currency,bl.GlNumber GlId,
 CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NULL THEN 'CAPEX/OPEX' ELSE 'GL' END FundingSource,
 gl.GlName GlName,bl.CamId,bl.CamStatus,bl.CamComments,bl.LpoRequest LpoRequestId,bl.LpoStatus,
 i.InvoiceId,i.InvoiceNumber InvoiceNo,i.InvoiceAmount,i.InvoiceStatus
FROM dbo.BudgetSources b
JOIN dbo.Projects p ON p.BudgetSourceId=b.BudgetSourceId AND p.Status<>'Draft'
JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId AND pet.Status='Approved'
OUTER APPLY (
 SELECT SUM(blGl.Cost) Amount
 FROM dbo.BudgetLines blGl
 WHERE blGl.PetId=pet.PetId
  AND NULLIF(LTRIM(RTRIM(ISNULL(blGl.GlNumber,''))),'') IS NOT NULL
  AND ISNULL(blGl.Status,'Active')<>'Draft'
  AND ISNULL(blGl.CamStatus,'') NOT IN ('Rejected','Cancelled')
) glFunding
LEFT JOIN dbo.BudgetLines bl ON bl.PetId=pet.PetId AND ISNULL(bl.Status,'Active')<>'Draft'
 AND NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NULL
LEFT JOIN dbo.GLFunds gl ON UPPER(LTRIM(RTRIM(gl.GlNumber)))=UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))
LEFT JOIN dbo.Invoices i ON i.BudgetLineId=bl.BudgetLineId AND i.InvoiceStatus<>'Draft';
GO

CREATE OR ALTER VIEW dbo.vw_BudgetSourceInvoiceUtilization AS
SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId BudgetSource,
 CAST(N'P:' + CONVERT(nvarchar(20),bl.BudgetLineId) AS nvarchar(50)) DetailKey,
 CAST(N'Project' AS nvarchar(100)) DetailType,p.ProjectId,
 CAST(COALESCE(NULLIF(p.JiraKey,''),p.ProjectCode) AS nvarchar(100)) ProjectDisplayId,p.ProjectName,
 CAST(COALESCE(NULLIF(bl.PetReference,''),pet.Code) AS nvarchar(100)) DetailReference,
 CAST(bl.Cost AS decimal(19,2)) DetailBudget,bl.CamId,i.InvoiceId,i.InvoiceNumber,i.InvoiceStatus,i.InvoiceAmount,i.VendorName
FROM dbo.BudgetLines bl
JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId AND pet.Status='Approved'
JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId AND ISNULL(p.ProjectType,N'')<>N'OPEX Contract' AND p.Status<>'Draft'
JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
LEFT JOIN dbo.Invoices i ON i.BudgetLineId=bl.BudgetLineId AND i.InvoiceStatus NOT IN ('Rejected','Draft')
WHERE ISNULL(bl.Status,'Active')<>'Draft'
 AND NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NULL
UNION ALL
SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId BudgetSource,
 CAST(N'C:' + CONVERT(nvarchar(20),p.ProjectId) AS nvarchar(50)) DetailKey,
 CAST(N'OPEX Contract' AS nvarchar(100)) DetailType,p.ProjectId,
 CAST(COALESCE(NULLIF(p.JiraKey,''),p.ProjectCode) AS nvarchar(100)) ProjectDisplayId,p.ProjectName,
 CAST(p.ContractNumber AS nvarchar(100)) DetailReference,
 CAST(ISNULL(p.ContractBudget,0) AS decimal(19,2)) DetailBudget,p.MemoCamId,i.InvoiceId,i.InvoiceNumber,i.InvoiceStatus,i.InvoiceAmount,i.VendorName
FROM dbo.Projects p
JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
LEFT JOIN dbo.Invoices i ON i.ProjectId=p.ProjectId AND i.InvoiceStatus NOT IN ('Rejected','Draft')
WHERE p.ProjectType=N'OPEX Contract' AND p.Status<>'Draft'
 AND NULLIF(LTRIM(RTRIM(ISNULL(p.ContractGlNumber,''))),'') IS NULL
UNION ALL
SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId BudgetSource,
 CAST(N'N:' + CONVERT(nvarchar(20),l.NonProjectOpexLineId) AS nvarchar(50)) DetailKey,
 CAST(N'Non-Project OPEX' AS nvarchar(100)) DetailType,CAST(NULL AS int) ProjectId,
 CAST(COALESCE(l.EpmId,N'Non-Project OPEX') AS nvarchar(100)) ProjectDisplayId,
 CAST(COALESCE(l.Initiative,N'')+N' - '+COALESCE(l.LineItem,N'')+N' - '+COALESCE(l.Vendor,N'') AS nvarchar(500)) ProjectName,
 CAST(COALESCE(NULLIF(l.InvoiceMemoNumber,''),NULLIF(l.MemoCamId,''),l.InvoiceNumber) AS nvarchar(100)) DetailReference,
 CAST(COALESCE(l.BudgetApprovedAed,l.AmountApprovedAed,0) AS decimal(19,2)) DetailBudget,l.MemoCamId,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' AND l.InvoiceAmountAed IS NOT NULL THEN l.NonProjectOpexLineId END InvoiceId,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceNumber END InvoiceNumber,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceStatus END InvoiceStatus,
 CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(l.InvoiceStatus,''))))<>'REJECTED' THEN l.InvoiceAmountAed END InvoiceAmount,l.Vendor VendorName
FROM dbo.NonProjectOpexLines l
JOIN dbo.BudgetSources b ON b.BudgetType='OPEX' AND b.ExternalId=l.OpexReference;
GO

CREATE OR ALTER PROCEDURE dbo.sp_GetBudgetSources
AS
BEGIN
 SET NOCOUNT ON;
 WITH ApprovedUsage AS (
  SELECT p.BudgetSourceId,
   SUM(CASE WHEN ISNULL(pet.RequestedAmount,0)>ISNULL(glFunding.Amount,0)
     THEN ISNULL(pet.RequestedAmount,0)-ISNULL(glFunding.Amount,0) ELSE 0 END) Amount
  FROM dbo.Projects p
  JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId
  OUTER APPLY (
   SELECT SUM(bl.Cost) Amount
   FROM dbo.BudgetLines bl
   WHERE bl.PetId=pet.PetId
    AND NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NOT NULL
    AND ISNULL(bl.Status,'Active')<>'Draft'
    AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
  ) glFunding
  WHERE pet.Status='Approved' AND p.Status<>'Draft'
  GROUP BY p.BudgetSourceId
 ), GlRelease AS (
  SELECT p.BudgetSourceId,SUM(bl.Cost) Amount
  FROM dbo.BudgetLines bl
  JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId AND pet.Status='Approved'
  JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId AND p.Status<>'Draft'
  WHERE NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NOT NULL
   AND ISNULL(bl.Status,'Active')<>'Draft'
   AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
  GROUP BY p.BudgetSourceId
 ), NonProjectUsage AS (
  SELECT BudgetSourceId,SUM(AmountApprovedAed) Amount
  FROM dbo.vw_NonProjectOpexUtilization
  GROUP BY BudgetSourceId
 ), OpexContractUsage AS (
  SELECT p.BudgetSourceId,SUM(ISNULL(p.ContractBudget,0)) Amount
  FROM dbo.Projects p
  WHERE p.ProjectType=N'OPEX Contract' AND p.BudgetType=N'OPEX' AND p.Status<>'Draft'
   AND NULLIF(LTRIM(RTRIM(ISNULL(p.ContractGlNumber,''))),'') IS NULL
  GROUP BY p.BudgetSourceId
 )
 SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId,b.Description,b.Budget,
  CAST(ISNULL(u.Amount,0)+ISNULL(n.Amount,0)+ISNULL(c.Amount,0) AS decimal(19,2)) Utilization,
  b.ActualUtilization,
  CAST(ISNULL(b.AvailableBudget,0)+ISNULL(g.Amount,0) AS decimal(19,2)) AvailableBudget,
  b.LockedAmount,b.BudgetAfterLocked,b.ClaimAmount,
  CAST(ISNULL(b.NetBalance,0)+ISNULL(g.Amount,0) AS decimal(19,2)) NetBalance,
  b.SourceFile,b.LastSyncUtc,b.UpdatedUtc
 FROM dbo.BudgetSources b
 LEFT JOIN ApprovedUsage u ON u.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN GlRelease g ON g.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN NonProjectUsage n ON n.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN OpexContractUsage c ON c.BudgetSourceId=b.BudgetSourceId
 ORDER BY b.BudgetType,b.ExternalId;
END;
GO
