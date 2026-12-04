USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF COL_LENGTH('dbo.BudgetSources', 'ActualUtilization') IS NULL
BEGIN
 ALTER TABLE dbo.BudgetSources
 ADD ActualUtilization decimal(19,2) NOT NULL
  CONSTRAINT DF_BudgetSources_ActualUtilization DEFAULT (0);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_UpdateBudget
 @Id int,
 @Description nvarchar(1000),
 @Budget decimal(19,2),
 @Utilization decimal(19,2),
 @Available decimal(19,2),
 @User nvarchar(254),
 @ActualUtilization decimal(19,2)=NULL
AS
BEGIN
 IF NOT EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name IN ('Admin','Master')) THROW 50006,'Only Admin can edit CAPEX/OPEX.',1;
 UPDATE dbo.BudgetSources SET Description=@Description,Budget=@Budget,Utilization=@Utilization,AvailableBudget=@Available,
  ActualUtilization=ISNULL(@ActualUtilization,ActualUtilization),UpdatedUtc=SYSUTCDATETIME() WHERE BudgetSourceId=@Id;
 INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail) VALUES('BudgetSource',@Id,'Update',@User);
END;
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
  b.ActualUtilization,
  CAST(ISNULL(b.Budget,0)-ISNULL(u.Amount,0)-ISNULL(n.Amount,0) AS decimal(19,2)) AvailableBudget,
  b.LockedAmount,b.BudgetAfterLocked,b.ClaimAmount,
  CAST(ISNULL(b.Budget,0)-ISNULL(u.Amount,0)-ISNULL(n.Amount,0) AS decimal(19,2)) NetBalance,
  b.SourceFile,b.LastSyncUtc,b.UpdatedUtc
 FROM dbo.BudgetSources b
 LEFT JOIN ApprovedUsage u ON u.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN NonProjectUsage n ON n.BudgetSourceId=b.BudgetSourceId
 ORDER BY b.BudgetType,b.ExternalId;
END;
GO