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
 @ActualUtilization decimal(19,2)=NULL,
 @LockedAmount decimal(19,2)=NULL,
 @NetBalance decimal(19,2)=NULL
AS
BEGIN
 IF NOT EXISTS(
  SELECT 1
  FROM dbo.Users u
  JOIN dbo.UserRoles ur ON ur.UserId=u.UserId
  JOIN dbo.Roles r ON r.RoleId=ur.RoleId
  WHERE u.Email=@User AND r.Name IN ('Admin','Master')
 )
  THROW 50006,'Only Admin or Master can edit CAPEX/OPEX.',1;

 UPDATE dbo.BudgetSources
 SET Description=@Description,
  Budget=@Budget,
  Utilization=@Utilization,
  AvailableBudget=@Available,
  ActualUtilization=ISNULL(@ActualUtilization,ActualUtilization),
  LockedAmount=ISNULL(@LockedAmount,LockedAmount),
  NetBalance=ISNULL(@NetBalance,NetBalance),
  UpdatedUtc=SYSUTCDATETIME()
 WHERE BudgetSourceId=@Id;

 INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail)
 VALUES('BudgetSource',@Id,'Update',@User);
END;
GO
