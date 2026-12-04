USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SaveProject
 @ProjectId int=NULL,@IsJira bit,@JiraKey nvarchar(50)=NULL,@Name nvarchar(500),@Type nvarchar(100)=NULL,
 @Lead nvarchar(200),@Executive nvarchar(200),@Sme nvarchar(200)=NULL,@Size nvarchar(50)=NULL,
 @SizingScores nvarchar(max)=NULL,@Manager nvarchar(200)=NULL,@BudgetType nvarchar(10)=NULL,
 @BudgetSource int=NULL,@RequiresPet bit=1,@SkipReview bit=0,@User nvarchar(254)
AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @IsOpexContract bit=CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(@Type,''))))=N'OPEX CONTRACT' THEN 1 ELSE 0 END;
 SET @BudgetType=NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@BudgetType,'')))), '');
 IF @BudgetType IS NOT NULL AND @BudgetType NOT IN ('CAPEX','OPEX')
  THROW 50001,'Select CAPEX or OPEX.',1;
 IF (@BudgetType IS NULL AND @BudgetSource IS NOT NULL) OR (@BudgetType IS NOT NULL AND @BudgetSource IS NULL)
  THROW 50001,'Select CAPEX or OPEX and a matching budget source.',1;
 IF @BudgetType IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.BudgetSources WHERE BudgetSourceId=@BudgetSource AND BudgetType=@BudgetType)
  THROW 50001,'Budget source does not match CAPEX/OPEX selection.',1;
 IF @IsOpexContract=1
 BEGIN
  IF @BudgetType<>'OPEX' OR @BudgetSource IS NULL
   THROW 50001,'Select an OPEX budget source for this OPEX Contract.',1;
  SET @RequiresPet=0;
  SET @SkipReview=1;
 END
 ELSE IF @RequiresPet=0
 BEGIN
  SET @BudgetType=NULL;
  SET @BudgetSource=NULL;
  SET @SkipReview=0;
 END;
 IF EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name='Approver')
    AND NOT EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name IN ('Reviewer','Admin','Master'))
  THROW 50002,'Approver can view only.',1;
 IF @ProjectId IS NULL AND NULLIF(LTRIM(RTRIM(ISNULL(@JiraKey,''))),'') IS NOT NULL
    AND EXISTS(SELECT 1 FROM dbo.Projects WHERE UPPER(LTRIM(RTRIM(ISNULL(JiraKey,''))))=UPPER(LTRIM(RTRIM(@JiraKey))))
  THROW 50003,'This JIRA project is already registered.',1;
 IF @ProjectId IS NULL AND NULLIF(LTRIM(RTRIM(ISNULL(@JiraKey,''))),'') IS NULL
    AND EXISTS(SELECT 1 FROM dbo.Projects WHERE LOWER(LTRIM(RTRIM(ProjectName)))=LOWER(LTRIM(RTRIM(@Name))))
  THROW 50004,'This project is already registered.',1;
 IF @ProjectId IS NULL
 BEGIN
  INSERT dbo.Projects(IsJira,JiraKey,ProjectName,ProjectType,AccountableExecLead,AccountableExec,SmeLead,ProjectSize,ProjectSizingScores,ProjectManager,RequestorEmail,BudgetType,BudgetSourceId,RequiresPet,SkipReview,Status)
  VALUES(@IsJira,NULLIF(@JiraKey,''),@Name,@Type,@Lead,@Executive,@Sme,@Size,@SizingScores,@Manager,@User,@BudgetType,@BudgetSource,@RequiresPet,@SkipReview,CASE WHEN @RequiresPet=0 THEN 'Registered' ELSE 'Active' END);
  SET @ProjectId=SCOPE_IDENTITY();
 END
 ELSE
  UPDATE dbo.Projects SET IsJira=@IsJira,JiraKey=NULLIF(@JiraKey,''),ProjectName=@Name,ProjectType=@Type,AccountableExecLead=@Lead,AccountableExec=@Executive,SmeLead=@Sme,ProjectSize=@Size,ProjectSizingScores=@SizingScores,ProjectManager=@Manager,BudgetType=@BudgetType,BudgetSourceId=@BudgetSource,RequiresPet=@RequiresPet,SkipReview=@SkipReview,Status=CASE WHEN @RequiresPet=0 THEN 'Registered' ELSE Status END,UpdatedUtc=SYSUTCDATETIME()
  WHERE ProjectId=@ProjectId AND (RequestorEmail=@User OR EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name='Master'));
 SELECT ProjectId,ProjectCode FROM dbo.Projects WHERE ProjectId=@ProjectId;
END;
GO
