USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF COL_LENGTH('dbo.PETRequests','SkipApproval') IS NULL
 ALTER TABLE dbo.PETRequests ADD SkipApproval bit NOT NULL CONSTRAINT DF_PETRequests_SkipApproval DEFAULT 0;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SavePet
 @PetId int=NULL,@ProjectId int,@Code nvarchar(50),@Amount decimal(19,2),@Currency char(3),@User nvarchar(254),
 @VendorName nvarchar(300)=NULL,@Comments nvarchar(2000)=NULL,@ReviewRequired bit=NULL,@SkipApproval bit=NULL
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
  VALUES(@ProjectId,@Code,@Amount,@Currency,@InitialStatus,@ReviewerEmail,@ApproverEmail,@EffectiveReviewRequired,@EffectiveSkipApproval,@User);
  SET @PetId=SCOPE_IDENTITY();
  INSERT dbo.WorkflowHistory(PetId,ToStatus,ActionBy,Comments)
  VALUES(@PetId,@InitialStatus,@User,CASE WHEN @EffectiveReviewRequired=0 THEN 'Reviewer skipped for this PET request.' ELSE NULL END);
 END
 ELSE
 BEGIN
  SELECT @Status=Status,@EffectiveReviewRequired=ReviewRequired,@EffectiveSkipApproval=SkipApproval
  FROM dbo.PETRequests WHERE PetId=@PetId AND ProjectId=@ProjectId;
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
  ELSE
  BEGIN
   IF @Status IN('Draft','Pending Review','Pending Approval')
    UPDATE dbo.PETRequests SET Code=@Code,RequestedAmount=@Amount,Currency=@Currency,
     ReviewerEmail=COALESCE(NULLIF(ReviewerEmail,''),@ReviewerEmail),ApproverEmail=COALESCE(NULLIF(ApproverEmail,''),@ApproverEmail),
     UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
   IF @Status='Approved'
    UPDATE dbo.PETRequests SET VendorName=@VendorName,UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
  END
 END
 UPDATE dbo.Projects SET Status=CASE WHEN ISNULL(@ResubmitStatus,ISNULL(@Status,@InitialStatus))='Pending Approval' THEN 'PET Approval'
  WHEN ISNULL(@ResubmitStatus,ISNULL(@Status,@InitialStatus))='Sent Back' THEN 'PET Sent Back' ELSE 'PET Review' END,
  UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId AND ISNULL(@Status,'')<>'Approved';
 SELECT PetId,Status FROM dbo.PETRequests WHERE PetId=@PetId;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_PetDecision
 @PetId int,@Stage nvarchar(20),@Approve bit,@Comments nvarchar(2000),@User nvarchar(254),@BudgetSourceId int=NULL,@Decision nvarchar(30)=NULL
AS
BEGIN
 SET XACT_ABORT ON;
 BEGIN TRAN;
 DECLARE @Old nvarchar(50),@New nvarchar(50),@Amount decimal(19,2),@BudgetSource int,@Available decimal(19,2),
  @ProjectId int,@SelectedBudgetType nvarchar(10),@NormalizedDecision nvarchar(30),@SkipApproval bit,@ReviewRequired bit;
 DECLARE @ExecLead nvarchar(200),@Exec nvarchar(200),@UserDisplayName nvarchar(200),
  @AssignedReviewerEmail nvarchar(254),@AssignedApproverEmail nvarchar(254);
 SELECT @Old=pet.Status,@Amount=pet.RequestedAmount,@ProjectId=pet.ProjectId,@BudgetSource=p.BudgetSourceId,
  @ExecLead=p.AccountableExecLead,@Exec=p.AccountableExec,@AssignedReviewerEmail=pet.ReviewerEmail,
  @AssignedApproverEmail=pet.ApproverEmail,@SkipApproval=pet.SkipApproval,@ReviewRequired=pet.ReviewRequired
 FROM dbo.PETRequests pet WITH(UPDLOCK) JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE pet.PetId=@PetId;
 SET @NormalizedDecision=COALESCE(NULLIF(@Decision,''),CASE WHEN @Approve=1 THEN 'Approve' ELSE 'RejectCancel' END);
 SET @UserDisplayName=(SELECT DisplayName FROM dbo.Users WHERE Email=@User);
 IF @Stage='Review' AND ((@AssignedReviewerEmail IS NOT NULL AND LOWER(@AssignedReviewerEmail)<>LOWER(@User)) OR
  (@AssignedReviewerEmail IS NULL AND (LTRIM(RTRIM(ISNULL(@UserDisplayName,'')))<>LTRIM(RTRIM(ISNULL(@ExecLead,''))) OR @UserDisplayName IS NULL)))
  THROW 50009,'Only the assigned Accountable Executive Lead can review this PET.',1;
 IF @Stage='Approval' AND ((@AssignedApproverEmail IS NOT NULL AND LOWER(@AssignedApproverEmail)<>LOWER(@User)) OR
  (@AssignedApproverEmail IS NULL AND (LTRIM(RTRIM(ISNULL(@UserDisplayName,'')))<>LTRIM(RTRIM(ISNULL(@Exec,''))) OR @UserDisplayName IS NULL)))
  THROW 50009,'Only the assigned Accountable Executive can approve this PET.',1;
 IF @Stage='Review' AND @Old<>'Pending Review' THROW 50002,'PET is not awaiting review.',1;
 IF @Stage='Approval' AND @Old<>'Pending Approval' THROW 50003,'PET is not awaiting approval.',1;
 IF @Stage='AutoApproval' AND (@Old<>'Pending Approval' OR ISNULL(@SkipApproval,0)<>1 OR ISNULL(@ReviewRequired,1)<>0)
  THROW 50016,'Only a PET with both workflow stages skipped can be approved on save.',1;
 IF @Stage NOT IN('Review','Approval','AutoApproval') THROW 50017,'Select a valid PET workflow stage.',1;
 IF @Stage='AutoApproval' AND @NormalizedDecision<>'Approve' THROW 50018,'Automatic PET finalization can only approve.',1;
 IF @NormalizedDecision NOT IN('Approve','SendBack','RejectCancel') THROW 50013,'Select a valid decision.',1;
 IF @NormalizedDecision IN('SendBack','RejectCancel') AND NULLIF(LTRIM(RTRIM(ISNULL(@Comments,''))),'') IS NULL
  THROW 50014,'Comments / reason is required for this decision.',1;
 IF @Stage IN('Review','Approval','AutoApproval') AND @NormalizedDecision='Approve'
 BEGIN
  IF @BudgetSourceId IS NULL THROW 50015,'Select a CapEx source before approval.',1;
  SELECT @SelectedBudgetType=BudgetType FROM dbo.BudgetSources WHERE BudgetSourceId=@BudgetSourceId;
  IF @SelectedBudgetType IS NULL THROW 50010,'Selected CapEx source was not found.',1;
  IF @SelectedBudgetType<>'CAPEX' THROW 50011,'Select a CapEx budget source for approval.',1;
  SET @BudgetSource=@BudgetSourceId;
 END
 SET @New=CASE WHEN @NormalizedDecision='SendBack' THEN 'Sent Back'
  WHEN @NormalizedDecision='RejectCancel' THEN 'Rejected'
  WHEN @Stage='AutoApproval' OR (@Stage='Review' AND ISNULL(@SkipApproval,0)=1) THEN 'Approved'
  WHEN @Stage='Review' THEN 'Pending Approval' ELSE 'Approved' END;
 IF @New='Approved'
 BEGIN
  SELECT @Available=AvailableBudget FROM dbo.BudgetSources WITH(UPDLOCK) WHERE BudgetSourceId=@BudgetSource;
  IF @Available<@Amount THROW 50004,'Insufficient remaining budget.',1;
  UPDATE dbo.BudgetSources SET Utilization=Utilization+@Amount,AvailableBudget=AvailableBudget-@Amount,
   NetBalance=NetBalance-@Amount,UpdatedUtc=SYSUTCDATETIME() WHERE BudgetSourceId=@BudgetSource;
 END
 UPDATE dbo.PETRequests SET Status=@New,
  ReviewerEmail=CASE WHEN @Stage='Review' AND @New<>'Sent Back' THEN @User ELSE ReviewerEmail END,
  ReviewComments=CASE WHEN @Stage='Review' THEN @Comments ELSE ReviewComments END,
  ReviewedUtc=CASE WHEN @Stage='Review' AND @New<>'Sent Back' THEN SYSUTCDATETIME() ELSE ReviewedUtc END,
  ApproverEmail=CASE WHEN @Stage='Approval' AND @New<>'Sent Back' THEN @User ELSE ApproverEmail END,
  ApprovalComments=CASE WHEN @Stage='Approval' THEN @Comments
   WHEN @Stage IN('Review','AutoApproval') AND @New='Approved' THEN 'Approver skipped for this PET request.'
   ELSE ApprovalComments END,
  ApprovedUtc=CASE WHEN @New='Approved' THEN SYSUTCDATETIME() ELSE ApprovedUtc END,
  RejectedUtc=CASE WHEN @New='Rejected' THEN SYSUTCDATETIME() ELSE RejectedUtc END,
  UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId;
 UPDATE dbo.Projects SET Status=CASE WHEN @New='Approved' THEN 'Approved' WHEN @New='Rejected' THEN 'PET Rejected'
  WHEN @New='Sent Back' THEN 'PET Sent Back' ELSE 'PET Approval' END,
  BudgetType=CASE WHEN @NormalizedDecision='Approve' AND @BudgetSourceId IS NOT NULL THEN 'CAPEX' ELSE BudgetType END,
  BudgetSourceId=CASE WHEN @NormalizedDecision='Approve' AND @BudgetSourceId IS NOT NULL THEN @BudgetSource ELSE BudgetSourceId END,
  UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId;
 INSERT dbo.WorkflowHistory(PetId,FromStatus,ToStatus,ActionBy,Comments)
 VALUES(@PetId,@Old,@New,@User,CASE WHEN @Stage='AutoApproval' THEN 'Reviewer and approver skipped at PET registration.' ELSE @Comments END);
 COMMIT;
END;
GO
