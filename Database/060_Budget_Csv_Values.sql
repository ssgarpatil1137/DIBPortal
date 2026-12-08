USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_GetBudgetSources
AS
BEGIN
 SET NOCOUNT ON;
 WITH ApprovedUsage AS (
  SELECT p.BudgetSourceId, SUM(pet.RequestedAmount) Amount
  FROM dbo.Projects p
  JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId
  WHERE pet.Status='Approved'
  GROUP BY p.BudgetSourceId
 ), NonProjectUsage AS (
  SELECT BudgetSourceId, SUM(AmountApprovedAed) Amount
  FROM dbo.vw_NonProjectOpexUtilization
  GROUP BY BudgetSourceId
 )
 SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId,b.Description,b.Budget,
  CAST(ISNULL(u.Amount,0)+ISNULL(n.Amount,0) AS decimal(19,2)) Utilization,
  b.ActualUtilization,b.AvailableBudget,
  b.LockedAmount,b.BudgetAfterLocked,b.ClaimAmount,
  CAST(ISNULL(b.Budget,0)-ISNULL(u.Amount,0)-ISNULL(n.Amount,0) AS decimal(19,2)) NetBalance,
  b.SourceFile,b.LastSyncUtc,b.UpdatedUtc
 FROM dbo.BudgetSources b
 LEFT JOIN ApprovedUsage u ON u.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN NonProjectUsage n ON n.BudgetSourceId=b.BudgetSourceId
 ORDER BY b.BudgetType,b.ExternalId;
END;
GO
