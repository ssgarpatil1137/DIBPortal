USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_UpdateBudgetSource
    @Id int,
    @Description nvarchar(1000),
    @Budget decimal(19,2),
    @User nvarchar(254),
    @ActualUtilization decimal(19,2)=NULL,
    @LockedAmount decimal(19,2)=NULL,
    @NetBalance decimal(19,2)=NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS(
        SELECT 1
        FROM dbo.Users u
        JOIN dbo.UserRoles ur ON ur.UserId=u.UserId
        JOIN dbo.Roles r ON r.RoleId=ur.RoleId
        WHERE u.Email=@User AND r.Name IN ('Admin','Master')
    )
        THROW 50006,'Only Admin or Master can edit CAPEX/OPEX.',1;

    BEGIN TRAN;

    DECLARE @CurrentBudget decimal(19,2),@CurrentUtilization decimal(19,2),@Available decimal(19,2);
    SELECT @CurrentBudget=Budget,@CurrentUtilization=Utilization,@Available=AvailableBudget
    FROM dbo.BudgetSources WITH(UPDLOCK,HOLDLOCK)
    WHERE BudgetSourceId=@Id;

    IF @CurrentBudget IS NULL THROW 50007,'Budget source was not found.',1;

    SET @Available=@Available+(@Budget-@CurrentBudget);
    IF @Available<0 THROW 50008,'Budget cannot be below the amount already utilized or reserved.',1;

    UPDATE dbo.BudgetSources
    SET Description=@Description,Budget=@Budget,Utilization=@CurrentUtilization,AvailableBudget=@Available,
        ActualUtilization=ISNULL(@ActualUtilization,ActualUtilization),
        LockedAmount=ISNULL(@LockedAmount,LockedAmount),NetBalance=ISNULL(@NetBalance,NetBalance),
        UpdatedUtc=SYSUTCDATETIME()
    WHERE BudgetSourceId=@Id;

    INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail)
    VALUES('BudgetSource',@Id,'Update',@User);

    COMMIT;
END;
GO

IF DATABASE_PRINCIPAL_ID('dfm_app') IS NOT NULL
    GRANT EXECUTE ON dbo.sp_UpdateBudgetSource TO dfm_app;
GO
