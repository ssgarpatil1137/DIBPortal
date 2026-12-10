USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF COL_LENGTH('dbo.Invoices','InvoiceMemoNumber') IS NULL
    ALTER TABLE dbo.Invoices ADD InvoiceMemoNumber NVARCHAR(100) NULL;
GO

CREATE OR ALTER PROCEDURE dbo.sp_SaveInvoice
 @Id int=NULL,@Line int=NULL,@Vendor nvarchar(300),@Justification nvarchar(1000)=NULL,@Gl nvarchar(50)=NULL,
 @Number nvarchar(100),@Amount decimal(19,2),@Status nvarchar(50),@PaymentDate date=NULL,@User nvarchar(254),@Project int=NULL,
 @InvoiceDate date=NULL,@VendorSubmissionDate date=NULL,@Department nvarchar(200)=NULL,@InvoiceMemoNumber nvarchar(100)=NULL
AS
BEGIN
 SET NOCOUNT ON;
 IF (@Project IS NULL AND @Line IS NULL) OR (@Project IS NOT NULL AND @Line IS NOT NULL)
  THROW 50080,'Select either an OPEX Contract or a Budget Line for the invoice.',1;
 IF @Project IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.Projects WHERE ProjectId=@Project AND ProjectType=N'OPEX Contract')
  THROW 50081,'Direct invoices can be created only for an OPEX Contract.',1;
 IF @Line IS NOT NULL AND EXISTS(SELECT 1 FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE bl.BudgetLineId=@Line AND p.ProjectType=N'OPEX Contract')
  THROW 50082,'OPEX Contract invoices must be linked directly to the contract.',1;
 IF @InvoiceDate IS NULL THROW 50083,'Invoice date is required.',1;
 IF @Id IS NULL
 BEGIN
  INSERT dbo.Invoices(ProjectId,BudgetLineId,VendorName,Justification,GlNumber,InvoiceNumber,InvoiceAmount,InvoiceStatus,PaymentDate,InvoiceDate,VendorSubmissionDate,Department,InvoiceMemoNumber,CreatedBy)
  VALUES(@Project,@Line,@Vendor,@Justification,@Gl,@Number,@Amount,@Status,@PaymentDate,@InvoiceDate,@VendorSubmissionDate,NULLIF(LTRIM(RTRIM(@Department)),''),NULLIF(LTRIM(RTRIM(@InvoiceMemoNumber)),''),@User);
  SET @Id=SCOPE_IDENTITY();
 END
 ELSE
  UPDATE dbo.Invoices SET ProjectId=@Project,BudgetLineId=@Line,VendorName=@Vendor,Justification=@Justification,GlNumber=@Gl,
   InvoiceNumber=@Number,InvoiceAmount=@Amount,InvoiceStatus=@Status,PaymentDate=@PaymentDate,InvoiceDate=@InvoiceDate,
   VendorSubmissionDate=@VendorSubmissionDate,Department=NULLIF(LTRIM(RTRIM(@Department)),''),InvoiceMemoNumber=NULLIF(LTRIM(RTRIM(@InvoiceMemoNumber)),''),UpdatedUtc=SYSUTCDATETIME()
  WHERE InvoiceId=@Id;
 SELECT InvoiceId FROM dbo.Invoices WHERE InvoiceId=@Id;
END;
GO
