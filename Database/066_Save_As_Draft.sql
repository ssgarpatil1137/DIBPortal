USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF COL_LENGTH('dbo.BudgetLines','Status') IS NULL
    ALTER TABLE dbo.BudgetLines ADD Status nvarchar(50) NOT NULL CONSTRAINT DF_BudgetLines_Status DEFAULT N'Active';
GO

IF OBJECT_ID('dbo.CK_PETRequests_DraftAmount','C') IS NULL
BEGIN
    DECLARE @PetAmountConstraint sysname;
    DECLARE @DropConstraintSql nvarchar(max);
    WHILE EXISTS(
        SELECT 1 FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID('dbo.PETRequests')
          AND definition LIKE '%RequestedAmount%'
          AND name<>'CK_PETRequests_DraftAmount'
    )
    BEGIN
        SELECT TOP 1 @PetAmountConstraint=name
        FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID('dbo.PETRequests')
          AND definition LIKE '%RequestedAmount%'
          AND name<>'CK_PETRequests_DraftAmount';
        SET @DropConstraintSql=N'ALTER TABLE dbo.PETRequests DROP CONSTRAINT '+QUOTENAME(@PetAmountConstraint);
        EXEC sys.sp_executesql @DropConstraintSql;
        SET @PetAmountConstraint=NULL;
    END;
    ALTER TABLE dbo.PETRequests ADD CONSTRAINT CK_PETRequests_DraftAmount
        CHECK(RequestedAmount>=0 AND (Status=N'Draft' OR RequestedAmount>0));
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SaveProject
 @ProjectId int=NULL,@IsJira bit,@JiraKey nvarchar(50)=NULL,@Name nvarchar(500),@Type nvarchar(100)=NULL,
 @Lead nvarchar(200),@Executive nvarchar(200),@Sme nvarchar(200)=NULL,@Size nvarchar(50)=NULL,
 @SizingScores nvarchar(max)=NULL,@Manager nvarchar(200)=NULL,@BudgetType nvarchar(10)=NULL,
 @BudgetSource int=NULL,@RequiresPet bit=1,@SkipReview bit=0,@User nvarchar(254),@SaveAsDraft bit=0
AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @IsOpexContract bit=CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(@Type,''))))=N'OPEX CONTRACT' THEN 1 ELSE 0 END;
 SET @BudgetType=NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@BudgetType,'')))), '');
 IF @BudgetType IS NOT NULL AND @BudgetType NOT IN ('CAPEX','OPEX')
  THROW 50001,'Select CAPEX or OPEX.',1;
 IF (@BudgetType IS NULL AND @BudgetSource IS NOT NULL) OR (@BudgetType IS NOT NULL AND @BudgetSource IS NULL AND @SaveAsDraft=0)
  THROW 50001,'Select CAPEX or OPEX and a matching budget source.',1;
 IF @BudgetSource IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.BudgetSources WHERE BudgetSourceId=@BudgetSource AND BudgetType=@BudgetType)
  THROW 50001,'Budget source does not match CAPEX/OPEX selection.',1;
 IF @IsOpexContract=1
 BEGIN
  IF @SaveAsDraft=0 AND (@BudgetType<>'OPEX' OR @BudgetSource IS NULL)
   THROW 50001,'Select an OPEX budget source for this OPEX Contract.',1;
  IF @SaveAsDraft=1 AND @BudgetType IS NOT NULL AND @BudgetType<>'OPEX'
   THROW 50001,'OPEX Contract budget type must be OPEX.',1;
  SET @RequiresPet=0;
  SET @SkipReview=1;
 END
 ELSE IF @RequiresPet=0
 BEGIN
  SET @BudgetType=NULL;
  SET @BudgetSource=NULL;
  SET @SkipReview=0;
 END;
 IF @SaveAsDraft=1 AND @ProjectId IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM dbo.Projects WHERE ProjectId=@ProjectId AND Status='Draft')
  THROW 50005,'Only a new or existing draft project can be saved as draft.',1;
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
  VALUES(@IsJira,NULLIF(@JiraKey,''),@Name,@Type,@Lead,@Executive,@Sme,@Size,@SizingScores,@Manager,@User,@BudgetType,@BudgetSource,@RequiresPet,@SkipReview,
   CASE WHEN @SaveAsDraft=1 THEN 'Draft' WHEN @RequiresPet=0 THEN 'Registered' ELSE 'Active' END);
  SET @ProjectId=SCOPE_IDENTITY();
 END
 ELSE
  UPDATE dbo.Projects SET IsJira=@IsJira,JiraKey=NULLIF(@JiraKey,''),ProjectName=@Name,ProjectType=@Type,AccountableExecLead=@Lead,AccountableExec=@Executive,SmeLead=@Sme,ProjectSize=@Size,ProjectSizingScores=@SizingScores,ProjectManager=@Manager,BudgetType=@BudgetType,BudgetSourceId=@BudgetSource,RequiresPet=@RequiresPet,SkipReview=@SkipReview,
   Status=CASE WHEN @SaveAsDraft=1 THEN 'Draft'
    WHEN Status='Draft' THEN CASE WHEN @RequiresPet=0 THEN 'Registered' ELSE 'Active' END
    WHEN @RequiresPet=0 THEN 'Registered' ELSE Status END,UpdatedUtc=SYSUTCDATETIME()
  WHERE ProjectId=@ProjectId AND (RequestorEmail=@User OR EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name='Master'));
 SELECT ProjectId,ProjectCode FROM dbo.Projects WHERE ProjectId=@ProjectId;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SavePet
 @PetId int=NULL,@ProjectId int,@Code nvarchar(50),@Amount decimal(19,2),@Currency char(3),@User nvarchar(254),
 @VendorName nvarchar(300)=NULL,@Comments nvarchar(2000)=NULL,@ReviewRequired bit=NULL,@SkipApproval bit=NULL,@SaveAsDraft bit=0
AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @SkipReview bit,@RequiresPet bit,@InitialStatus nvarchar(50),@Status nvarchar(50),@ReviewerEmail nvarchar(254),
  @ApproverEmail nvarchar(254),@ResubmitStatus nvarchar(50),@EffectiveReviewRequired bit,@EffectiveSkipApproval bit;
 SELECT @SkipReview=p.SkipReview,@RequiresPet=p.RequiresPet,@ReviewerEmail=reviewer.Email,@ApproverEmail=approver.Email
 FROM dbo.Projects p
 LEFT JOIN dbo.Users reviewer ON LTRIM(RTRIM(reviewer.DisplayName))=LTRIM(RTRIM(p.AccountableExecLead))
 LEFT JOIN dbo.Users approver ON LTRIM(RTRIM(approver.DisplayName))=LTRIM(RTRIM(p.AccountableExec))
 WHERE p.ProjectId=@ProjectId;
 IF ISNULL(@RequiresPet,0)=0 THROW 50008,'This project does not require PET registration.',1;
 SET @EffectiveReviewRequired=CASE WHEN @ReviewRequired IS NULL THEN CASE WHEN ISNULL(@SkipReview,0)=1 THEN 0 ELSE 1 END ELSE @ReviewRequired END;
 SET @EffectiveSkipApproval=ISNULL(@SkipApproval,0);
 SET @InitialStatus=CASE WHEN @EffectiveReviewRequired=0 THEN 'Pending Approval' ELSE 'Pending Review' END;
 IF @PetId IS NULL
 BEGIN
  INSERT dbo.PETRequests(ProjectId,Code,RequestedAmount,Currency,Status,ReviewerEmail,ApproverEmail,ReviewRequired,SkipApproval,CreatedBy)
  VALUES(@ProjectId,@Code,@Amount,@Currency,CASE WHEN @SaveAsDraft=1 THEN 'Draft' ELSE @InitialStatus END,@ReviewerEmail,@ApproverEmail,@EffectiveReviewRequired,@EffectiveSkipApproval,@User);
  SET @PetId=SCOPE_IDENTITY();
  INSERT dbo.WorkflowHistory(PetId,ToStatus,ActionBy,Comments)
  VALUES(@PetId,CASE WHEN @SaveAsDraft=1 THEN 'Draft' ELSE @InitialStatus END,@User,
   CASE WHEN @SaveAsDraft=1 THEN 'Saved as draft.' WHEN @EffectiveReviewRequired=0 THEN 'Reviewer skipped for this PET request.' ELSE NULL END);
 END
 ELSE
 BEGIN
  SELECT @Status=Status,@EffectiveReviewRequired=ReviewRequired,@EffectiveSkipApproval=SkipApproval
  FROM dbo.PETRequests WHERE PetId=@PetId AND ProjectId=@ProjectId;
  IF @Status IS NULL THROW 50008,'PET request was not found.',1;
  IF @SaveAsDraft=1 AND @Status<>'Draft' THROW 50008,'Only a new or existing draft PET can be saved as draft.',1;
  SET @EffectiveReviewRequired=CASE WHEN @ReviewRequired IS NULL THEN ISNULL(@EffectiveReviewRequired,CASE WHEN ISNULL(@SkipReview,0)=1 THEN 0 ELSE 1 END) ELSE @ReviewRequired END;
  SET @EffectiveSkipApproval=ISNULL(@SkipApproval,ISNULL(@EffectiveSkipApproval,0));
  IF @Status='Sent Back'
  BEGIN
   IF NULLIF(LTRIM(RTRIM(ISNULL(@Comments,''))),'') IS NULL THROW 50012,'Requester comments / amendment notes are required before resubmitting.',1;
   SET @ResubmitStatus=CASE WHEN @EffectiveReviewRequired=1 THEN 'Pending Review' ELSE 'Pending Approval' END;
   UPDATE dbo.PETRequests SET Code=@Code,RequestedAmount=@Amount,Currency=@Currency,Status=@ResubmitStatus,
    ReviewRequired=@EffectiveReviewRequired,SkipApproval=@EffectiveSkipApproval,
    ReviewerEmail=COALESCE(NULLIF(ReviewerEmail,''),@ReviewerEmail),ApproverEmail=COALESCE(NULLIF(ApproverEmail,''),@ApproverEmail),
    UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
   INSERT dbo.WorkflowHistory(PetId,FromStatus,ToStatus,ActionBy,Comments)
   VALUES(@PetId,@Status,@ResubmitStatus,@User,@Comments);
  END
  ELSE IF @Status='Draft' AND @SaveAsDraft=0
  BEGIN
   SET @ResubmitStatus=@InitialStatus;
   UPDATE dbo.PETRequests SET Code=@Code,RequestedAmount=@Amount,Currency=@Currency,Status=@ResubmitStatus,
    ReviewRequired=@EffectiveReviewRequired,SkipApproval=@EffectiveSkipApproval,
    ReviewerEmail=COALESCE(NULLIF(@ReviewerEmail,''),ReviewerEmail),ApproverEmail=COALESCE(NULLIF(@ApproverEmail,''),ApproverEmail),
    UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
   INSERT dbo.WorkflowHistory(PetId,FromStatus,ToStatus,ActionBy,Comments)
   VALUES(@PetId,@Status,@ResubmitStatus,@User,'Submitted from draft.');
  END
  ELSE IF @Status='Draft'
   UPDATE dbo.PETRequests SET Code=@Code,RequestedAmount=@Amount,Currency=@Currency,ReviewRequired=@EffectiveReviewRequired,
    SkipApproval=@EffectiveSkipApproval,UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
  ELSE
  BEGIN
   IF @Status IN('Pending Review','Pending Approval')
    UPDATE dbo.PETRequests SET Code=@Code,RequestedAmount=@Amount,Currency=@Currency,
     ReviewerEmail=COALESCE(NULLIF(ReviewerEmail,''),@ReviewerEmail),ApproverEmail=COALESCE(NULLIF(ApproverEmail,''),@ApproverEmail),
     UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
   IF @Status='Approved'
    UPDATE dbo.PETRequests SET VendorName=@VendorName,UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
  END
 END
 IF @SaveAsDraft=0
 BEGIN
  UPDATE dbo.Projects SET Status=CASE WHEN ISNULL(@ResubmitStatus,ISNULL(@Status,@InitialStatus))='Pending Approval' THEN 'PET Approval'
   WHEN ISNULL(@ResubmitStatus,ISNULL(@Status,@InitialStatus))='Sent Back' THEN 'PET Sent Back' ELSE 'PET Review' END,
   UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId AND ISNULL(@Status,'')<>'Approved';
 END;
 SELECT PetId,Status FROM dbo.PETRequests WHERE PetId=@PetId;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SaveBudgetLine
 @Id int=NULL,@Pet int,@Vendor nvarchar(300),@Justification nvarchar(1000)=NULL,@Cost decimal(19,2),@Currency char(3),@Gl nvarchar(50)=NULL,@PetRef nvarchar(100)=NULL,@CamId nvarchar(100)=NULL,@CamStatus nvarchar(50)=NULL,@CamComments nvarchar(1000)=NULL,@LpoRequest nvarchar(100)=NULL,@LpoStatus nvarchar(50)=NULL,@LpoComments nvarchar(1000)=NULL,@User nvarchar(254),@CamCreatedDate date=NULL,@CamApprovedDate date=NULL,@LpoIssueDate date=NULL,@SaveAsDraft bit=0
AS
BEGIN
 SET NOCOUNT ON;
 SET @Gl=NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@Gl,'')))), '');
 IF (@SaveAsDraft=0 AND @Cost<=0) OR (@SaveAsDraft=1 AND @Cost<0) THROW 50045,'A valid Budget Line amount is required.',1;
 IF @Id IS NULL AND @SaveAsDraft=0 AND NOT EXISTS(SELECT 1 FROM dbo.PETRequests WHERE PetId=@Pet AND Status='Approved') THROW 50016,'Budget Lines can be added only after the selected PET is approved.',1;
 IF @Id IS NOT NULL AND @SaveAsDraft=1 AND NOT EXISTS(SELECT 1 FROM dbo.BudgetLines WHERE BudgetLineId=@Id AND Status='Draft') THROW 50016,'Only a new or existing draft Budget Line can be saved as draft.',1;
 IF @Gl IS NOT NULL AND @SaveAsDraft=0
 BEGIN
  DECLARE @AvailableGL decimal(19,2);
  SELECT @AvailableGL=FundAmount-ISNULL((SELECT SUM(bl.Cost)
   FROM dbo.BudgetLines bl
   JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
   WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
    AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled')
    AND ISNULL(bl.Status,'Active')<>'Draft'
    AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
    AND (@Id IS NULL OR bl.BudgetLineId<>@Id)),0)
  FROM dbo.GLFunds g WITH(UPDLOCK)
  WHERE UPPER(LTRIM(RTRIM(g.GlNumber)))=@Gl
   AND (g.IsActive=1 OR EXISTS(SELECT 1 FROM dbo.BudgetLines existing WHERE existing.BudgetLineId=@Id AND UPPER(LTRIM(RTRIM(ISNULL(existing.GlNumber,''))))=@Gl));
  IF @AvailableGL IS NULL THROW 50046,'Selected GL is not active or was not found.',1;
  IF @Cost>@AvailableGL THROW 50047,'Budget Line amount exceeds the available GL balance.',1;
 END;
 IF @Id IS NULL
 BEGIN
  INSERT dbo.BudgetLines(PetId,Vendor,Justification,Cost,Currency,GlNumber,PetReference,CamId,CamStatus,CamCreatedDate,CamApprovedDate,CamComments,LpoRequest,LpoStatus,LpoIssueDate,LpoComments,CreatedBy,Status)
  VALUES(@Pet,ISNULL(@Vendor,''),@Justification,@Cost,@Currency,@Gl,@PetRef,@CamId,@CamStatus,@CamCreatedDate,@CamApprovedDate,@CamComments,@LpoRequest,@LpoStatus,@LpoIssueDate,@LpoComments,@User,CASE WHEN @SaveAsDraft=1 THEN 'Draft' ELSE 'Active' END);
  SET @Id=SCOPE_IDENTITY();
 END
 ELSE
  UPDATE dbo.BudgetLines SET Vendor=ISNULL(@Vendor,''),Justification=@Justification,Cost=@Cost,Currency=@Currency,GlNumber=@Gl,PetReference=@PetRef,CamId=@CamId,CamStatus=@CamStatus,CamCreatedDate=@CamCreatedDate,CamApprovedDate=@CamApprovedDate,CamComments=@CamComments,LpoRequest=@LpoRequest,LpoStatus=@LpoStatus,LpoIssueDate=@LpoIssueDate,LpoComments=@LpoComments,Status=CASE WHEN @SaveAsDraft=1 THEN 'Draft' WHEN Status='Draft' THEN 'Active' ELSE Status END,UpdatedUtc=SYSUTCDATETIME() WHERE BudgetLineId=@Id;
 SELECT BudgetLineId FROM dbo.BudgetLines WHERE BudgetLineId=@Id;
END;
GO

CREATE OR ALTER VIEW dbo.vw_ProjectPortfolio AS
SELECT p.ProjectId,p.ProjectCode,p.JiraKey,p.ProjectName,p.ProjectType,p.AccountableExecLead,p.AccountableExec,p.SmeLead,p.ProjectSize,p.ProjectSizingScores,p.ProjectManager,p.RequestorEmail,COALESCE(u.DisplayName,p.RequestorEmail) RequestorName,p.BudgetType,p.BudgetSourceId,p.RequiresPet,p.SkipReview,p.Status,p.CreatedUtc,
 b.ExternalId BudgetSource,b.Budget,b.Utilization,
 CAST(ISNULL(b.Budget,0)-ISNULL((SELECT SUM(x.RequestedAmount) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND ISNULL(x.Status,'') NOT IN ('Draft','Rejected','Cancelled')),0)+ISNULL((SELECT SUM(bl.Cost) FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=p.ProjectId AND ISNULL(bl.Status,'Active')<>'Draft' AND NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NOT NULL AND ISNULL(pet.Status,'') NOT IN ('Draft','Rejected','Cancelled') AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')),0) AS decimal(19,2)) AvailableBudget,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId) PetCount,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND x.Status='Approved') ApprovedPetCount,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND x.Status='Pending Review') PendingReviewPetCount,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND x.Status='Pending Approval') PendingApprovalPetCount,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND x.Status='Rejected') RejectedPetCount,
 (SELECT COUNT(*) FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND x.Status='Sent Back') SentBackPetCount,
 (SELECT COUNT(*) FROM dbo.SpendItems s JOIN dbo.PETRequests pet ON pet.PetId=s.PetId WHERE pet.ProjectId=p.ProjectId) SpendRequestCount,
 (SELECT COUNT(*) FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=p.ProjectId) BudgetLineCount,
 (SELECT COUNT(*) FROM dbo.Invoices i WHERE i.InvoiceStatus<>'Draft' AND (i.ProjectId=p.ProjectId OR i.BudgetLineId IN (SELECT bl.BudgetLineId FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=p.ProjectId))) InvoiceCount,
 (SELECT ISNULL(SUM(i.InvoiceAmount),0) FROM dbo.Invoices i WHERE i.InvoiceStatus<>'Draft' AND (i.ProjectId=p.ProjectId OR i.BudgetLineId IN (SELECT bl.BudgetLineId FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=p.ProjectId))) InvoicedAmount,
 p.PlatformId,pl.Name PlatformName,p.VendorId,v.Name VendorName,p.ContractNumber,p.ContractStartDate,p.ContractEndDate,p.ContractBudget,p.ContractGlNumber,p.MemoCamId,p.MemoCamStatus,p.LpoSoNumber,p.ContractDescription,p.ContractStatus,p.ContractClosedDate,
 CASE WHEN p.ContractStartDate IS NULL OR p.ContractEndDate IS NULL THEN NULL WHEN YEAR(p.ContractStartDate)=YEAR(p.ContractEndDate) THEN CONVERT(VARCHAR(4),YEAR(p.ContractStartDate)) ELSE CONVERT(VARCHAR(4),YEAR(p.ContractStartDate))+'-'+RIGHT(CONVERT(VARCHAR(4),YEAR(p.ContractEndDate)),2) END ContractYear,
 CAST(CASE WHEN p.ProjectType=N'OPEX Contract' AND p.ContractEndDate<CONVERT(date,GETDATE()) AND ISNULL(p.ContractStatus,N'Open')<>N'Closed' THEN 1 ELSE 0 END AS bit) IsExpiredUnclosed,
 DATEDIFF(day,CONVERT(date,GETDATE()),p.ContractEndDate) DaysToExpiry
FROM dbo.Projects p
LEFT JOIN dbo.Users u ON u.Email=p.RequestorEmail
LEFT JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId
LEFT JOIN dbo.Platforms pl ON pl.PlatformId=p.PlatformId
LEFT JOIN dbo.Vendors v ON v.VendorId=p.VendorId;
GO

CREATE OR ALTER VIEW dbo.vw_ManagementDashboard AS
WITH ApprovedUsage AS (
 SELECT p.BudgetType,SUM(pet.RequestedAmount) Amount
 FROM dbo.Projects p
 JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId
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

CREATE OR ALTER VIEW dbo.vw_GLFundBalances AS
SELECT g.GLFundId GlFundId,g.GlNumber,g.GlName,g.FundAmount,
 CAST(ISNULL((SELECT SUM(bl.Cost) FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
  WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
   AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled') AND ISNULL(bl.Status,'Active')<>'Draft'
   AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')),0) AS decimal(19,2)) ReservedAmount,
 CAST(g.FundAmount-ISNULL((SELECT SUM(bl.Cost) FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
  WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
   AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled') AND ISNULL(bl.Status,'Active')<>'Draft'
   AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')),0) AS decimal(19,2)) AvailableBalance,
 g.IsActive,g.CreatedUtc,g.CreatedBy,g.UpdatedUtc,g.UpdatedBy,
 CAST(CASE WHEN EXISTS(SELECT 1 FROM dbo.BudgetLines bl WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))) THEN 1 ELSE 0 END AS bit) IsUsed
FROM dbo.GLFunds g;
GO

CREATE OR ALTER VIEW dbo.vw_CapexProjectUtilization AS
SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId BudgetSource,b.Description BudgetDescription,
 p.ProjectId,p.ProjectCode,p.ProjectName,pet.PetId,pet.Code PetCode,pet.Status PetStatus,pet.RequestedAmount PetAmount,pet.ApprovedUtc,
 bl.BudgetLineId,bl.Vendor,bl.Justification,bl.Cost,bl.Currency,bl.GlNumber GlId,
 CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))),'') IS NULL THEN 'CAPEX/OPEX' ELSE 'GL' END FundingSource,
 gl.GlName GlName,bl.CamId,bl.CamStatus,bl.CamComments,bl.LpoRequest LpoRequestId,bl.LpoStatus,
 i.InvoiceId,i.InvoiceNumber InvoiceNo,i.InvoiceAmount,i.InvoiceStatus
FROM dbo.BudgetSources b
JOIN dbo.Projects p ON p.BudgetSourceId=b.BudgetSourceId AND p.Status<>'Draft'
JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId AND pet.Status='Approved'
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
  SELECT p.BudgetSourceId,SUM(pet.RequestedAmount) Amount
  FROM dbo.Projects p JOIN dbo.PETRequests pet ON pet.ProjectId=p.ProjectId
  WHERE pet.Status='Approved' AND p.Status<>'Draft'
  GROUP BY p.BudgetSourceId
 ), NonProjectUsage AS (
  SELECT BudgetSourceId,SUM(AmountApprovedAed) Amount
  FROM dbo.vw_NonProjectOpexUtilization
  GROUP BY BudgetSourceId
 ), OpexContractUsage AS (
  SELECT p.BudgetSourceId,SUM(ISNULL(p.ContractBudget,0)) Amount
  FROM dbo.Projects p
  WHERE p.ProjectType=N'OPEX Contract' AND p.BudgetType=N'OPEX' AND p.Status<>'Draft'
  GROUP BY p.BudgetSourceId
 )
 SELECT b.BudgetSourceId,b.BudgetType,b.ExternalId,b.Description,b.Budget,
  CAST(ISNULL(u.Amount,0)+ISNULL(n.Amount,0)+ISNULL(c.Amount,0) AS decimal(19,2)) Utilization,
  b.ActualUtilization,b.AvailableBudget,b.LockedAmount,b.BudgetAfterLocked,b.ClaimAmount,b.NetBalance,
  b.SourceFile,b.LastSyncUtc,b.UpdatedUtc
 FROM dbo.BudgetSources b
 LEFT JOIN ApprovedUsage u ON u.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN NonProjectUsage n ON n.BudgetSourceId=b.BudgetSourceId
 LEFT JOIN OpexContractUsage c ON c.BudgetSourceId=b.BudgetSourceId
 ORDER BY b.BudgetType,b.ExternalId;
END;
GO
