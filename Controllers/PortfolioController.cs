using System;
using System.Collections.Generic;
using System.Configuration;
using System.Data.SqlClient;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Globalization;
using System.Text;
using System.Threading.Tasks;
using System.Web;
using System.Web.Http;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using DFM.Web.Infrastructure;
using DFM.Web.Models;

namespace DFM.Web.Controllers
{
    [ApiAuthorize, RoutePrefix("api/portfolio")]
    public class PortfolioController : ApiController
    {
        private static readonly string[] DepartmentOptions = { "Business", "CET", "CIO Office", "Core", "CRM", "CTO", "Data", "EA&I", "EIS", "Governance", "Risk", "RTB", "Test Gov." };
        private static readonly string[] UnitTypeOptions = { "Nos", "Man Days", "Man Months", "Calender Months", "Fixed Scope" };
        private static readonly string[] CostTypeOptions = {
            "Hardware Purchase", "Hardware Rental", "Hardware AMC", "Software License Purchase", "Software License Subscription", "Software License AMC", "Escrow Agreement",
            "Project Management Services", "Business Analysis", "Architecture /Design", "SME Consulting Services", "Training", "in Months", "Application/Interface Development",
            "Software Customization", "Software Installation & Configuration", "Hardware Installation & Configuration", "Annual Support Operations", "QA Functional Testing",
            "QA Integration Testing", "QA Performance Testing", "QA Load Testing", "QA Test Automation", "SEC Penetration Testing", "UAT Functional Testing",
            "Professional Certification", "Quality Assurance (External)", "Travel & Accommodation", "Premises Rent", "Premises Fit out"
        };

        [HttpGet, Route("dashboard")]
        public IHttpActionResult Dashboard(string projectKey = "DMGT", string accountableExec = "Zahoor Ul Islam (IT Dept)")
        {
            var canReview = User.IsInRole("Reviewer");
            var canApprove = User.IsInRole("Approver");
            var approvalPets = Db.Query(@"SELECT pet.* FROM dbo.PETRequests pet JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId CROSS APPLY (SELECT DisplayName FROM dbo.Users WHERE Email=@user) currentUser WHERE LTRIM(RTRIM(ISNULL(p.ProjectType,'')))<>'OPEX Contract' AND ((@canReview=1 AND pet.Status='Pending Review' AND (LOWER(ISNULL(pet.ReviewerEmail,''))=LOWER(@user) OR (ISNULL(pet.ReviewerEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExecLead,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,'')))))) OR (@canApprove=1 AND pet.Status='Pending Approval' AND (LOWER(ISNULL(pet.ApproverEmail,''))=LOWER(@user) OR (ISNULL(pet.ApproverEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExec,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,''))))))) ORDER BY pet.CreatedUtc DESC", P("@user", User.Identity.Name), P("@canReview", canReview), P("@canApprove", canApprove)).Concat(DelegatedApprovalPets()).ToList();
            AttachPetAssignmentDisplayNames(approvalPets);
            return Ok(new {
                metrics = Db.Query("SELECT * FROM vw_ManagementDashboard"),
                projects = Db.Query(@"SELECT p.*,
                    ISNULL(petCounts.ApprovedPetCount,0) ApprovedPetCount,
                    ISNULL(petCounts.PendingReviewPetCount,0) PendingReviewPetCount,
                    ISNULL(petCounts.PendingApprovalPetCount,0) PendingApprovalPetCount,
                    ISNULL(petCounts.RejectedPetCount,0) RejectedPetCount,
                    ISNULL(petCounts.SentBackPetCount,0) SentBackPetCount,
                    CAST(CASE WHEN activity.HasMyCreatedRecord=1 THEN 1 ELSE 0 END AS bit) HasMyCreatedRecord,
                    CAST(CASE WHEN assignment.HasMyPendingAssignment=1 THEN 1 ELSE 0 END AS bit) HasMyPendingAssignment,
                    CAST(CASE WHEN workflow.hasMyApprovedPet=1 THEN 1 ELSE 0 END AS bit) hasMyApprovedPet,
                    CAST(CASE WHEN workflow.HasMyReviewedPet=1 THEN 1 ELSE 0 END AS bit) HasMyReviewedPet
                    FROM dbo.vw_ProjectPortfolio p
                    OUTER APPLY (SELECT
                        SUM(CASE WHEN x.Status='Approved' THEN 1 ELSE 0 END) ApprovedPetCount,
                        SUM(CASE WHEN x.Status='Pending Review' THEN 1 ELSE 0 END) PendingReviewPetCount,
                        SUM(CASE WHEN x.Status='Pending Approval' THEN 1 ELSE 0 END) PendingApprovalPetCount,
                        SUM(CASE WHEN x.Status='Rejected' THEN 1 ELSE 0 END) RejectedPetCount,
                        SUM(CASE WHEN x.Status='Sent Back' THEN 1 ELSE 0 END) SentBackPetCount
                        FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId) petCounts
                    OUTER APPLY (SELECT CAST(CASE WHEN EXISTS(SELECT 1 FROM dbo.PETRequests x WHERE x.ProjectId=p.ProjectId AND LOWER(LTRIM(RTRIM(ISNULL(x.CreatedBy,''))))=LOWER(LTRIM(RTRIM(@user))))
                        OR EXISTS(SELECT 1 FROM dbo.SpendItems s JOIN dbo.PETRequests x ON x.PetId=s.PetId WHERE x.ProjectId=p.ProjectId AND LOWER(LTRIM(RTRIM(ISNULL(s.CreatedBy,''))))=LOWER(LTRIM(RTRIM(@user))))
                        OR EXISTS(SELECT 1 FROM dbo.BudgetLines bl JOIN dbo.PETRequests x ON x.PetId=bl.PetId WHERE x.ProjectId=p.ProjectId AND LOWER(LTRIM(RTRIM(ISNULL(bl.CreatedBy,''))))=LOWER(LTRIM(RTRIM(@user))))
                        OR EXISTS(SELECT 1 FROM dbo.Invoices i LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId LEFT JOIN dbo.PETRequests x ON x.PetId=bl.PetId WHERE (i.ProjectId=p.ProjectId OR x.ProjectId=p.ProjectId) AND LOWER(LTRIM(RTRIM(ISNULL(i.CreatedBy,''))))=LOWER(LTRIM(RTRIM(@user)))) THEN 1 ELSE 0 END AS bit) HasMyCreatedRecord) activity
                    OUTER APPLY (SELECT TOP 1 DisplayName FROM dbo.Users WHERE LOWER(Email)=LOWER(@user)) currentUser
                    OUTER APPLY (SELECT CAST(CASE WHEN EXISTS(
                        SELECT 1 FROM dbo.PETRequests pet WHERE pet.ProjectId=p.ProjectId AND (
                            (pet.Status='Pending Review' AND (LOWER(ISNULL(pet.ReviewerEmail,''))=LOWER(@user) OR (ISNULL(pet.ReviewerEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExecLead,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,''))))))
                            OR (pet.Status='Pending Approval' AND (LOWER(ISNULL(pet.ApproverEmail,''))=LOWER(@user) OR (ISNULL(pet.ApproverEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExec,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,''))))))
                        )
                    ) OR EXISTS(
                        SELECT 1 FROM dbo.PETRequests pet JOIN dbo.vw_ActiveDelegations d ON LOWER(d.DelegateEmail)=LOWER(@user)
                        WHERE pet.ProjectId=p.ProjectId AND (
                            (d.DelegatorCanReview=1 AND pet.Status='Pending Review' AND (LOWER(ISNULL(pet.ReviewerEmail,''))=LOWER(d.DelegatorEmail) OR (ISNULL(pet.ReviewerEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExecLead,'')))=LTRIM(RTRIM(ISNULL(d.DelegatorName,''))))))
                            OR (d.DelegatorCanApprove=1 AND pet.Status='Pending Approval' AND (LOWER(ISNULL(pet.ApproverEmail,''))=LOWER(d.DelegatorEmail) OR (ISNULL(pet.ApproverEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExec,'')))=LTRIM(RTRIM(ISNULL(d.DelegatorName,''))))))
                        )
                    ) THEN 1 ELSE 0 END AS bit) HasMyPendingAssignment) assignment
                    OUTER APPLY (SELECT
                        CAST(CASE WHEN EXISTS(
                            SELECT 1 FROM dbo.PETRequests pet
                            LEFT JOIN dbo.WorkflowHistory wh ON wh.PetId=pet.PetId AND wh.ToStatus='Approved'
                            WHERE pet.ProjectId=p.ProjectId AND (pet.Status='Approved' OR pet.ApprovedUtc IS NOT NULL) AND (
                                LOWER(LTRIM(RTRIM(ISNULL(p.RequestorEmail,''))))=LOWER(LTRIM(RTRIM(@user)))
                                OR LOWER(LTRIM(RTRIM(ISNULL(pet.CreatedBy,''))))=LOWER(LTRIM(RTRIM(@user)))
                                OR LOWER(LTRIM(RTRIM(ISNULL(pet.ApproverEmail,''))))=LOWER(LTRIM(RTRIM(@user)))
                                OR LOWER(LTRIM(RTRIM(ISNULL(wh.ActionBy,''))))=LOWER(LTRIM(RTRIM(@user)))
                                OR LOWER(LTRIM(RTRIM(ISNULL(wh.OnBehalfOf,''))))=LOWER(LTRIM(RTRIM(@user)))
                            )
                        ) THEN 1 ELSE 0 END AS bit) hasMyApprovedPet,
                        CAST(CASE WHEN EXISTS(SELECT 1 FROM dbo.PETRequests pet WHERE pet.ProjectId=p.ProjectId AND pet.ReviewedUtc IS NOT NULL AND LOWER(LTRIM(RTRIM(ISNULL(pet.ReviewerEmail,''))))=LOWER(LTRIM(RTRIM(@user))))
                            OR EXISTS(SELECT 1 FROM dbo.WorkflowHistory wh JOIN dbo.PETRequests pet ON pet.PetId=wh.PetId WHERE pet.ProjectId=p.ProjectId AND pet.ReviewedUtc IS NOT NULL AND wh.ToStatus IN ('Pending Approval','Approved')
                                AND (LOWER(LTRIM(RTRIM(ISNULL(wh.ActionBy,''))))=LOWER(LTRIM(RTRIM(@user))) OR LOWER(LTRIM(RTRIM(ISNULL(wh.OnBehalfOf,''))))=LOWER(LTRIM(RTRIM(@user))))) THEN 1 ELSE 0 END AS bit) HasMyReviewedPet) workflow
                    WHERE @includeAllProjects=1 OR LOWER(ISNULL(p.RequestorEmail,''))=LOWER(@user) OR activity.HasMyCreatedRecord=1 OR assignment.HasMyPendingAssignment=1 OR workflow.hasMyApprovedPet=1 OR workflow.HasMyReviewedPet=1
                    ORDER BY p.CreatedUtc DESC", P("@user", User.Identity.Name), P("@includeAllProjects", true)),
                approvalPets = approvalPets,
                delegators = DelegationController.ReceivedDelegations(User.Identity.Name),
                budgets = Db.Query("EXEC dbo.sp_GetBudgetSources"),
                nonProjectOpex = Db.Query(@"SELECT l.*, b.SourceFile, b.CreatedUtc BatchCreatedUtc,
                    a.AttachmentId, a.OriginalName SupportingDocumentName, a.ContentType SupportingDocumentContentType
                    FROM dbo.NonProjectOpexLines l
                    JOIN dbo.NonProjectOpexBatches b ON b.NonProjectOpexBatchId=l.NonProjectOpexBatchId
                    OUTER APPLY (SELECT TOP 1 AttachmentId,OriginalName,ContentType FROM dbo.Attachments
                        WHERE EntityType='NonProjectOpexBatch' AND EntityId=b.NonProjectOpexBatchId ORDER BY AttachmentId DESC) a
                    WHERE @includeAll=1 OR LOWER(LTRIM(RTRIM(l.CreatedBy)))=LOWER(LTRIM(RTRIM(@user)))
                    ORDER BY l.CreatedUtc DESC", P("@includeAll", User.IsInRole("Admin") || User.IsInRole("Master")), P("@user", User.Identity.Name)),
                jira = Db.Query("EXEC dbo.sp_GetJiraRegistrationCandidates @projectKey,@exec", P("@projectKey", projectKey), P("@exec", accountableExec)),
                budgetUsage = Db.Query("SELECT * FROM vw_CapexProjectUtilization ORDER BY BudgetSource,ApprovedUtc DESC"),
                nonProjectBudgetUsage = Db.Query("SELECT * FROM dbo.vw_NonProjectOpexUtilization ORDER BY BudgetSource,CreatedUtc DESC"),
                budgetInvoiceUsage = Db.Query("SELECT * FROM dbo.vw_BudgetSourceInvoiceUtilization ORDER BY BudgetSource,InvoiceId")
            });
        }

        [HttpGet, Route("approval-monitoring")]
        public IHttpActionResult ApprovalMonitoring(bool allStatuses = false)
        {
            try
            {
                return Ok(Db.Query(@"SELECT bl.BudgetLineId,bl.PetId,pet.ProjectId,pet.Code PetCode,pet.Status PetStatus,pet.RequestedAmount PetAmount,
                    bl.Vendor,bl.Justification,bl.Cost,bl.Currency,bl.GlNumber,bl.PetReference,
                    bl.CamId,bl.CamStatus,bl.CamCreatedDate,bl.CamApprovedDate,bl.LpoRequest,bl.LpoStatus,bl.LpoIssueDate,bl.CreatedUtc
                    FROM dbo.BudgetLines bl
                    JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                    WHERE (@AllStatuses=1 OR pet.Status='Approved')
                    ORDER BY bl.BudgetLineId", P("@AllStatuses", allStatuses)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [HttpGet, Route("vendor-invoices")]
        public IHttpActionResult VendorInvoices(bool allStatuses = false)
        {
            try
            {
                return Ok(Db.Query(@"SELECT i.InvoiceId,i.BudgetLineId,bl.PetId,COALESCE(i.ProjectId,pet.ProjectId) ProjectId,i.VendorName,i.InvoiceNumber,i.InvoiceAmount,i.InvoiceStatus,i.PaymentDate,i.InvoiceDate,i.VendorSubmissionDate,i.SystemEntryDate,i.Department,i.CreatedUtc
                    FROM dbo.Invoices i
                    LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId
                    LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                    WHERE i.ProjectId IS NOT NULL OR @AllStatuses=1 OR pet.Status='Approved'
                    ORDER BY i.InvoiceId", P("@AllStatuses", allStatuses)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [HttpGet, Route("projects/{projectId:int}")]
        public IHttpActionResult Project(int projectId)
        {
            if (!CanAccessProject(projectId)) return Content(HttpStatusCode.Forbidden, "You are not authorized to view this project.");
            var sets = Db.QueryMultiple("EXEC dbo.sp_GetProjectDetail @id", new SqlParameter("@id", projectId));
            var pets = sets[1];
            AttachPetAssignmentDisplayNames(pets);
            var budgetLines = sets[3];
            AttachBudgetLineSourceSpendItems(budgetLines);
            var attachments = sets[5];
            attachments.AddRange(Db.Query(@"SELECT AttachmentId,EntityType,EntityId,OriginalName,ContentType,FileSize,UploadedUtc
                FROM dbo.Attachments
                                WHERE (EntityType IN ('BudgetLineCAM','BudgetLineLPO')
                                    AND EntityId IN (SELECT b.BudgetLineId FROM dbo.BudgetLines b JOIN dbo.PETRequests p ON p.PetId=b.PetId WHERE p.ProjectId=@ProjectId))
                                    OR (EntityType='InvoiceDocument'
                                    AND EntityId IN (SELECT i.InvoiceId FROM dbo.Invoices i LEFT JOIN dbo.BudgetLines b ON b.BudgetLineId=i.BudgetLineId LEFT JOIN dbo.PETRequests p ON p.PetId=b.PetId WHERE i.ProjectId=@ProjectId OR p.ProjectId=@ProjectId))", P("@ProjectId", projectId)));
            return Ok(new {
                project = sets[0].FirstOrDefault(),
                pets = pets,
                spendItems = sets[2],
                budgetLines = budgetLines,
                invoices = sets[4],
                attachments = attachments
            });
        }

        private static void AttachPetAssignmentDisplayNames(List<Dictionary<string, object>> pets)
        {
            if (pets == null || pets.Count == 0) return;
            var petIds = pets.Select(pet => Convert.ToInt32(pet["PetId"])).Distinct().ToList();
            var parameters = new List<SqlParameter>();
            var parameterNames = petIds.Select((petId, index) => "@Pet" + index).ToArray();
            for (var index = 0; index < petIds.Count; index++) parameters.Add(P(parameterNames[index], petIds[index]));
            var assignments = Db.Query(@"SELECT pet.PetId,
                    CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(pet.ReviewerEmail,''))),'') IS NULL THEN p.AccountableExecLead
                         ELSE COALESCE(NULLIF(LTRIM(RTRIM(reviewer.DisplayName)),''),LTRIM(RTRIM(pet.ReviewerEmail))) END ReviewerDisplayName,
                    CASE WHEN NULLIF(LTRIM(RTRIM(ISNULL(pet.ApproverEmail,''))),'') IS NULL THEN p.AccountableExec
                         ELSE COALESCE(NULLIF(LTRIM(RTRIM(approver.DisplayName)),''),LTRIM(RTRIM(pet.ApproverEmail))) END ApproverDisplayName
                FROM dbo.PETRequests pet
                JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
                OUTER APPLY (SELECT TOP 1 u.DisplayName FROM dbo.Users u WHERE LOWER(LTRIM(RTRIM(u.Email)))=LOWER(LTRIM(RTRIM(pet.ReviewerEmail))) ORDER BY u.UserId) reviewer
                OUTER APPLY (SELECT TOP 1 u.DisplayName FROM dbo.Users u WHERE LOWER(LTRIM(RTRIM(u.Email)))=LOWER(LTRIM(RTRIM(pet.ApproverEmail))) ORDER BY u.UserId) approver
                WHERE pet.PetId IN (" + string.Join(",", parameterNames) + ")", parameters.ToArray());
            foreach (var assignment in assignments)
            {
                var pet = pets.FirstOrDefault(item => Convert.ToInt32(item["PetId"]) == Convert.ToInt32(assignment["PetId"]));
                if (pet == null) continue;
                pet["ReviewerDisplayName"] = assignment["ReviewerDisplayName"];
                pet["ApproverDisplayName"] = assignment["ApproverDisplayName"];
            }
        }

        [HttpGet, Route("projects/{projectId:int}/audit")]
        public IHttpActionResult ProjectAudit(int projectId)
        {
            if (!CanAccessProject(projectId)) return Content(HttpStatusCode.Forbidden, "You are not authorized to view this project activity.");
            return Ok(ProjectAuditRows(projectId));
        }

        [HttpGet, Route("projects/{projectId:int}/audit/export")]
        public HttpResponseMessage ExportProjectAudit(int projectId)
        {
            if (!CanAccessProject(projectId)) return Request.CreateErrorResponse(HttpStatusCode.Forbidden, "You are not authorized to view this project activity.");
            var rows = ProjectAuditRows(projectId);
            var csv = new StringBuilder();
            csv.AppendLine("Action,Record Type,Record ID,User,Details,Before,After,When (UTC)");
            foreach (var row in rows)
            {
                csv.Append(CsvField(row["ActionName"])).Append(',')
                    .Append(CsvField(row["EntityType"])).Append(',')
                    .Append(CsvField(row["EntityId"])).Append(',')
                    .Append(CsvField(row["UserEmail"])).Append(',')
                    .Append(CsvField(row["Detail"])).Append(',')
                    .Append(CsvField(row["OldValue"])).Append(',')
                    .Append(CsvField(row["NewValue"])).Append(',')
                    .Append(CsvField(row["ActionUtc"])).AppendLine();
            }
            var response = new HttpResponseMessage(HttpStatusCode.OK);
            response.Content = new ByteArrayContent(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv.ToString())).ToArray());
            response.Content.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
            response.Content.Headers.ContentDisposition = new ContentDispositionHeaderValue("attachment") { FileName = "project-activity-" + projectId + ".csv" };
            return response;
        }

        private List<Dictionary<string, object>> ProjectAuditRows(int projectId)
        {
            return Db.Query(@"SELECT EntityType,EntityId,ActionName,UserEmail,Detail,ActionUtc,OldValue,NewValue FROM (
                SELECT 'Project' EntityType,p.ProjectId EntityId,'Created' ActionName,COALESCE(p.CreatedBy,p.RequestorEmail) UserEmail,p.ProjectName Detail,p.CreatedUtc ActionUtc,CAST(NULL AS nvarchar(max)) OldValue,CAST(NULL AS nvarchar(max)) NewValue FROM dbo.Projects p WHERE p.ProjectId=@ProjectId AND NOT EXISTS(SELECT 1 FROM dbo.AuditLog a WHERE a.EntityType='Project' AND a.EntityId=p.ProjectId AND a.ActionName='Create')
                UNION ALL SELECT 'PETRequest',pet.PetId,'Created',pet.CreatedBy,pet.Code,pet.CreatedUtc,CAST(NULL AS nvarchar(max)),CAST(NULL AS nvarchar(max)) FROM dbo.PETRequests pet WHERE pet.ProjectId=@ProjectId
                UNION ALL SELECT 'SpendItem',s.SpendItemId,'Created',s.CreatedBy,s.Description,s.CreatedUtc,CAST(NULL AS nvarchar(max)),CAST(NULL AS nvarchar(max)) FROM dbo.SpendItems s JOIN dbo.PETRequests pet ON pet.PetId=s.PetId WHERE pet.ProjectId=@ProjectId AND NOT EXISTS(SELECT 1 FROM dbo.AuditLog a WHERE a.EntityType='SpendItem' AND a.EntityId=s.SpendItemId AND a.ActionName='Create')
                UNION ALL SELECT 'BudgetLine',bl.BudgetLineId,'Created',bl.CreatedBy,bl.Justification,bl.CreatedUtc,CAST(NULL AS nvarchar(max)),CAST(NULL AS nvarchar(max)) FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=@ProjectId AND NOT EXISTS(SELECT 1 FROM dbo.AuditLog a WHERE a.EntityType='BudgetLine' AND a.EntityId=bl.BudgetLineId AND a.ActionName='Create')
                UNION ALL SELECT 'Invoice',i.InvoiceId,'Created',i.CreatedBy,i.InvoiceNumber,i.CreatedUtc,CAST(NULL AS nvarchar(max)),CAST(NULL AS nvarchar(max)) FROM dbo.Invoices i LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE (i.ProjectId=@ProjectId OR pet.ProjectId=@ProjectId) AND NOT EXISTS(SELECT 1 FROM dbo.AuditLog a WHERE a.EntityType='Invoice' AND a.EntityId=i.InvoiceId AND a.ActionName='Create')
                UNION ALL SELECT a.EntityType,a.EntityId,a.ActionName,a.UserEmail,a.Detail,a.ActionUtc,a.OldValue,a.NewValue FROM dbo.AuditLog a WHERE (a.EntityType='Project' AND a.EntityId=@ProjectId)
                    OR (a.EntityType='PETRequest' AND a.EntityId IN (SELECT PetId FROM dbo.PETRequests WHERE ProjectId=@ProjectId))
                    OR (a.EntityType='SpendItem' AND a.EntityId IN (SELECT s.SpendItemId FROM dbo.SpendItems s JOIN dbo.PETRequests pet ON pet.PetId=s.PetId WHERE pet.ProjectId=@ProjectId))
                    OR (a.EntityType='BudgetLine' AND a.EntityId IN (SELECT bl.BudgetLineId FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE pet.ProjectId=@ProjectId))
                    OR (a.EntityType='Invoice' AND a.EntityId IN (SELECT i.InvoiceId FROM dbo.Invoices i LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId WHERE i.ProjectId=@ProjectId OR pet.ProjectId=@ProjectId))
                UNION ALL SELECT 'Workflow',h.PetId,h.ToStatus,h.ActionBy,h.Comments,h.ActionUtc,CONVERT(nvarchar(max),h.FromStatus),CONVERT(nvarchar(max),h.ToStatus) FROM dbo.WorkflowHistory h JOIN dbo.PETRequests pet ON pet.PetId=h.PetId WHERE pet.ProjectId=@ProjectId
            ) activity ORDER BY ActionUtc DESC", P("@ProjectId", projectId));
        }

        private static string CsvField(object value)
        {
            if (value == null || value == DBNull.Value) return "";
            var text = value is DateTime
                ? ((DateTime)value).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)
                : Convert.ToString(value, CultureInfo.InvariantCulture);
            var first = text.TrimStart();
            if (value is string && (first.StartsWith("=") || first.StartsWith("+") || first.StartsWith("-") || first.StartsWith("@"))) text = "'" + text;
            return "\"" + text.Replace("\"", "\"\"") + "\"";
        }

        private bool CanAccessProject(int projectId)
        {
            return Db.Query("SELECT TOP 1 1 Allowed FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", projectId)).Count > 0;
        }

        [ApiAuthorize("Admin"), HttpGet, Route("roles")]
        public IHttpActionResult Roles()
        {
            var users = Db.Query(@"SELECT u.UserId,u.Email,u.DisplayName,u.IsActive,u.PortalAccess,
                STUFF((SELECT ',' + r.Name FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE ur.UserId=u.UserId FOR XML PATH('')),1,1,'') Roles
                FROM dbo.Users u ORDER BY u.DisplayName,u.Email");
            var roles = Db.Query("SELECT Name FROM dbo.Roles WHERE Name NOT IN ('Requestor','Master') ORDER BY CASE Name WHEN 'Reviewer' THEN 1 WHEN 'Approver' THEN 2 WHEN 'Admin' THEN 3 ELSE 4 END,Name");
            return Ok(new { users = users, roles = roles.Select(row => Convert.ToString(row["Name"])).ToArray() });
        }

        [ApiAuthorize("Admin"), HttpPost, Route("roles")]
        public IHttpActionResult SaveRoles(RoleAssignmentRequest value)
        {
            if (value == null || value.UserId <= 0) return BadRequest("User is required.");
            var requestedRoles = new HashSet<string>(value.Roles ?? new string[0], StringComparer.OrdinalIgnoreCase);
            requestedRoles.Remove("Requestor");
            requestedRoles.Remove("Master");
            if (requestedRoles.Count > 1) return BadRequest("Select only one elevated role: Reviewer, Approver, or Admin.");
            var selectedRole = requestedRoles.FirstOrDefault() ?? "Requestor";
            if (selectedRole != "Requestor" && selectedRole != "Reviewer" && selectedRole != "Approver" && selectedRole != "Admin") return BadRequest("Select a configured user role.");
            try
            {
                Db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
                    IF NOT EXISTS(SELECT 1 FROM dbo.Users WITH (UPDLOCK,HOLDLOCK) WHERE UserId=@user) THROW 50011,'User was not found.',1;
                    IF EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.UserId=@user AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                       AND @role NOT IN ('Admin','Master')
                       AND NOT EXISTS(SELECT 1 FROM dbo.Users u WITH (UPDLOCK,HOLDLOCK) JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.UserId<>@user AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                        THROW 50010,'Cannot remove the last active Admin.',1;
                    DELETE ur FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE ur.UserId=@user AND r.Name IN ('Reviewer','Approver','Admin','Master');
                    INSERT dbo.UserRoles(UserId,RoleId) SELECT @user,RoleId FROM dbo.Roles WHERE Name=@role AND NOT EXISTS(SELECT 1 FROM dbo.UserRoles WHERE UserId=@user AND RoleId=dbo.Roles.RoleId);
                    INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail,Detail) VALUES('User',@user,'RolesUpdated',@actor,@role);
                    COMMIT;",
                    P("@user", value.UserId), P("@role", selectedRole), P("@actor", User.Identity.Name));
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin"), HttpPost, Route("users")]
        public IHttpActionResult SaveUser(UserManagementRequest value)
        {
            if (value == null) return BadRequest("User details are required.");
            var email = (value.Email ?? "").Trim().TrimEnd(';', ',').Trim().ToLowerInvariant();
            var displayName = (value.DisplayName ?? "").Trim();
            if (email.Length == 0 || email.Length > 254 || !email.Contains("@") || email.StartsWith("@") || email.EndsWith("@")) return BadRequest("Enter a valid email address.");
            if (displayName.Length == 0 || displayName.Length > 200) return BadRequest("Display name is required and must be 200 characters or fewer.");

            var requestedRoles = new HashSet<string>(value.Roles ?? new string[0], StringComparer.OrdinalIgnoreCase);
            requestedRoles.Remove("Requestor");
            if (requestedRoles.Count > 1) return BadRequest("Select only one elevated role: Reviewer, Approver, or Admin.");
            var role = requestedRoles.FirstOrDefault() ?? "Requestor";
            if (role != "Requestor" && role != "Reviewer" && role != "Approver" && role != "Admin" && role != "Master") return BadRequest("Select a configured user role.");

            var password = value.Password ?? "";
            if (password.Length > 0 && !ValidAdminPassword(password)) return BadRequest("Password must be at least 10 characters and contain upper, lower, number and symbol.");
            if (value.ResetSecurityQuestion && (!value.UserId.HasValue || password.Length == 0)) return BadRequest("A reset requires an existing user and an Admin-issued temporary password.");
            var answer = (value.SecurityAnswer ?? "").Trim();
            var setQuestion = value.SecurityQuestionId.HasValue && answer.Length > 0;
            if ((value.SecurityQuestionId.HasValue || answer.Length > 0) && !setQuestion && !value.ResetSecurityQuestion) return BadRequest("Select a security question and enter its answer, or choose Reset security question.");
            if (setQuestion && value.ResetSecurityQuestion) return BadRequest("Set a security question or reset it, not both.");
            if (setQuestion && !AuthController.SecurityQuestionExists(value.SecurityQuestionId.Value)) return BadRequest("Select an active security question.");

            byte[] passwordSalt = null, passwordHash = null, answerSalt = null, answerHash = null;
            if (password.Length > 0) PasswordSecurity.CreateHash(password, out passwordSalt, out passwordHash);
            if (setQuestion) PasswordSecurity.CreateHash(answer.ToUpperInvariant(), out answerSalt, out answerHash);

            try
            {
                Db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
                    DECLARE @UserId int=@requestedUserId;
                    IF @UserId IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.Users WITH (UPDLOCK,HOLDLOCK) WHERE UserId=@UserId) THROW 50011,'User was not found.',1;
                    IF EXISTS(SELECT 1 FROM dbo.Users WHERE Email=@email AND (@UserId IS NULL OR UserId<>@UserId)) THROW 50012,'A user with this email already exists.',1;
                                        IF @UserId IS NOT NULL AND EXISTS(SELECT 1 FROM dbo.Users WHERE UserId=@UserId AND Email<>@email)
                                             AND (EXISTS(SELECT 1 FROM dbo.Projects WHERE RequestorEmail=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.PETRequests WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId) OR ReviewerEmail=(SELECT Email FROM dbo.Users WHERE UserId=@UserId) OR ApproverEmail=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.WorkflowHistory WHERE ActionBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.SpendItems WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.BudgetLines WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.Invoices WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.Attachments WHERE UploadedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.GLFunds WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId) OR UpdatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.NonProjectOpexBatches WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId))
                                                 OR EXISTS(SELECT 1 FROM dbo.NonProjectOpexLines WHERE CreatedBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId) OR HandledBy=(SELECT Email FROM dbo.Users WHERE UserId=@UserId)))
                                                THROW 50014,'Email cannot be changed while business records use the current address.',1;
                    IF @UserId IS NOT NULL AND EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.UserId=@UserId AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                       AND (@isActive=0 OR @portalAccess=0 OR @role NOT IN ('Admin','Master'))
                       AND NOT EXISTS(SELECT 1 FROM dbo.Users u WITH (UPDLOCK,HOLDLOCK) JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.UserId<>@UserId AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                        THROW 50010,'Cannot disable, remove, or revoke access from the last active Admin.',1;
                    IF @UserId IS NULL
                    BEGIN
                        INSERT dbo.Users(Email,DisplayName,IsActive,PortalAccess,RequiresPasswordSetup,PasswordSalt,PasswordHash,SecurityQuestionId,SecurityAnswerSalt,SecurityAnswerHash)
                        VALUES(@email,@displayName,@isActive,@portalAccess,CASE WHEN @setPassword=1 THEN 0 ELSE 1 END,@passwordSalt,@passwordHash,CASE WHEN @setQuestion=1 THEN @questionId ELSE NULL END,@answerSalt,@answerHash);
                        SET @UserId=CONVERT(int,SCOPE_IDENTITY());
                    END
                    ELSE
                    BEGIN
                        UPDATE dbo.Users SET Email=@email,DisplayName=@displayName,IsActive=@isActive,PortalAccess=@portalAccess,
                            PasswordSalt=CASE WHEN @setPassword=1 THEN @passwordSalt ELSE PasswordSalt END,
                            PasswordHash=CASE WHEN @setPassword=1 THEN @passwordHash ELSE PasswordHash END,
                            RequiresPasswordSetup=CASE WHEN @resetQuestion=1 THEN 1 WHEN @setPassword=1 THEN 0 ELSE RequiresPasswordSetup END,
                            SecurityQuestionId=CASE WHEN @resetQuestion=1 THEN NULL WHEN @setQuestion=1 THEN @questionId ELSE SecurityQuestionId END,
                            SecurityAnswerSalt=CASE WHEN @resetQuestion=1 THEN NULL WHEN @setQuestion=1 THEN @answerSalt ELSE SecurityAnswerSalt END,
                            SecurityAnswerHash=CASE WHEN @resetQuestion=1 THEN NULL WHEN @setQuestion=1 THEN @answerHash ELSE SecurityAnswerHash END,
                            UpdatedUtc=SYSUTCDATETIME() WHERE UserId=@UserId;
                    END;
                    DELETE ur FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE ur.UserId=@UserId AND r.Name IN ('Reviewer','Approver','Admin','Master');
                    IF NOT EXISTS(SELECT 1 FROM dbo.UserRoles WHERE UserId=@UserId AND RoleId=(SELECT RoleId FROM dbo.Roles WHERE Name='Requestor'))
                        INSERT dbo.UserRoles(UserId,RoleId) SELECT @UserId,RoleId FROM dbo.Roles WHERE Name='Requestor';
                    IF @role<>'Requestor' AND NOT EXISTS(SELECT 1 FROM dbo.UserRoles WHERE UserId=@UserId AND RoleId=(SELECT RoleId FROM dbo.Roles WHERE Name=@role))
                        INSERT dbo.UserRoles(UserId,RoleId) SELECT @UserId,RoleId FROM dbo.Roles WHERE Name=@role;
                    IF @isActive=0 OR @portalAccess=0 OR @setPassword=1 OR @resetQuestion=1
                    BEGIN
                        DELETE dbo.UserSessions WHERE UserId=@UserId;
                        DELETE dbo.PasswordResetTokens WHERE UserId=@UserId;
                    END;
                    INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail,Detail)
                    VALUES('User',@UserId,CASE WHEN @requestedUserId IS NULL THEN 'Created' ELSE 'Updated' END,@actor,
                        CONCAT('Email=',@email,'; Role=',@role,'; Active=',@isActive,'; PortalAccess=',@portalAccess,
                            CASE WHEN @resetQuestion=1 THEN '; CredentialResetRequired=1' WHEN @setPassword=1 THEN '; PasswordUpdated=1' ELSE '' END,
                            CASE WHEN @setQuestion=1 THEN '; SecurityQuestionUpdated=1' WHEN @resetQuestion=1 THEN '; SecurityQuestionReset=1' ELSE '' END));
                    COMMIT;",
                    P("@requestedUserId", value.UserId), P("@email", email), P("@displayName", displayName), P("@isActive", value.IsActive),
                    P("@portalAccess", value.PortalAccess), P("@role", role), P("@setPassword", password.Length > 0), PBinary("@passwordSalt", passwordSalt),
                    PBinary("@passwordHash", passwordHash), P("@setQuestion", setQuestion), P("@questionId", value.SecurityQuestionId),
                    PBinary("@answerSalt", answerSalt), PBinary("@answerHash", answerHash), P("@resetQuestion", value.ResetSecurityQuestion), P("@actor", User.Identity.Name));
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin"), HttpDelete, Route("users/{userId:int}")]
        public IHttpActionResult DeleteUser(int userId)
        {
            try
            {
                Db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
                    DECLARE @Email nvarchar(254);
                    SELECT @Email=Email FROM dbo.Users WITH (UPDLOCK,HOLDLOCK) WHERE UserId=@userId;
                    IF @Email IS NULL THROW 50011,'User was not found.',1;
                    IF EXISTS(SELECT 1 FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.RoleId=ur.RoleId JOIN dbo.Users u ON u.UserId=ur.UserId WHERE u.UserId=@userId AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                       AND NOT EXISTS(SELECT 1 FROM dbo.Users u WITH (UPDLOCK,HOLDLOCK) JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.UserId<>@userId AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name IN ('Admin','Master'))
                        THROW 50010,'Cannot delete the last active Admin.',1;
                    IF EXISTS(SELECT 1 FROM dbo.Projects WHERE RequestorEmail=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.PETRequests WHERE CreatedBy=@Email OR ReviewerEmail=@Email OR ApproverEmail=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.WorkflowHistory WHERE ActionBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.SpendItems WHERE CreatedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.BudgetLines WHERE CreatedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.Invoices WHERE CreatedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.Attachments WHERE UploadedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.GLFunds WHERE CreatedBy=@Email OR UpdatedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.NonProjectOpexBatches WHERE CreatedBy=@Email)
                       OR EXISTS(SELECT 1 FROM dbo.NonProjectOpexLines WHERE CreatedBy=@Email OR HandledBy=@Email)
                        THROW 50013,'User is linked to business records and cannot be deleted. Disable the account instead.',1;
                    INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail,Detail) VALUES('User',@userId,'Deleted',@actor,CONCAT('Email=',@Email));
                    IF OBJECT_ID('dbo.UserDelegations','U') IS NOT NULL
                        EXEC sp_executesql N'DELETE dbo.UserDelegations WHERE DelegatorUserId=@userId OR DelegateUserId=@userId;',N'@userId int',@userId=@userId;
                    DELETE dbo.UserSessions WHERE UserId=@userId;
                    DELETE dbo.PasswordResetTokens WHERE UserId=@userId;
                    DELETE dbo.UserRoles WHERE UserId=@userId;
                    DELETE dbo.Users WHERE UserId=@userId;
                    COMMIT;",
                    P("@userId", userId), P("@actor", User.Identity.Name));
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [HttpGet, Route("user-directory")]
        public IHttpActionResult UserDirectory()
        {
            try
            {
                return Ok(Db.Query(@"SELECT u.DisplayName,u.Email,
                    STUFF((SELECT ','+r.Name FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE ur.UserId=u.UserId ORDER BY r.Name FOR XML PATH('')),1,1,'') Roles
                    FROM dbo.Users u WHERE u.IsActive=1 AND u.PortalAccess=1 AND NULLIF(LTRIM(RTRIM(u.DisplayName)),'') IS NOT NULL ORDER BY u.DisplayName"));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [HttpGet, Route("currencies")]
        public IHttpActionResult Currencies()
        {
            try { return Ok(Db.Query("SELECT CurrencyID CurrencyId,Code,Name,RateToLocal,IsActive FROM dbo.Currencies ORDER BY Code")); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("currencies")]
        public IHttpActionResult SaveCurrency(CurrencyRequest value)
        {
            if (value == null) return BadRequest("Currency details are required.");
            value.Code = (value.Code ?? "").Trim().ToUpperInvariant();
            value.Name = (value.Name ?? "").Trim();
            if (value.Code.Length == 0) return BadRequest("Currency code is required.");
            if (value.Name.Length == 0) return BadRequest("Currency name is required.");
            if (value.RateToLocal <= 0) return BadRequest("Rate to local must be greater than zero.");
            try
            {
                return Ok(Db.Query(@"DECLARE @SavedCurrencyId INT = NULLIF(@CurrencyId,0);
                    IF @SavedCurrencyId IS NULL
                    BEGIN INSERT dbo.Currencies(Code,Name,RateToLocal,IsActive) VALUES(@Code,@Name,@RateToLocal,@IsActive); SET @SavedCurrencyId=CONVERT(INT,SCOPE_IDENTITY()); END
                    ELSE UPDATE dbo.Currencies SET Code=@Code,Name=@Name,RateToLocal=@RateToLocal,IsActive=@IsActive WHERE CurrencyID=@SavedCurrencyId;
                    SELECT CurrencyID CurrencyId,Code,Name,RateToLocal,IsActive FROM dbo.Currencies WHERE CurrencyID=@SavedCurrencyId",
                    P("@CurrencyId", value.CurrencyId ?? 0), P("@Code", value.Code), P("@Name", value.Name), P("@RateToLocal", value.RateToLocal), P("@IsActive", value.IsActive)).FirstOrDefault());
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [HttpGet, Route("vendors")]
        public IHttpActionResult Vendors()
        {
            try
            {
                var includeInactive = User.IsInRole("Admin") || User.IsInRole("Master");
                return Ok(Db.Query("SELECT VendorId,Name,IsActive,CreatedUtc,UpdatedUtc FROM dbo.Vendors WHERE @includeInactive=1 OR IsActive=1 ORDER BY Name", P("@includeInactive", includeInactive)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpGet, Route("vendors/{vendorId:int}/contracts")]
        public IHttpActionResult VendorContracts(int vendorId)
        {
            try
            {
                var vendor = Db.Query("SELECT VendorId,Name,IsActive FROM dbo.Vendors WHERE VendorId=@VendorId", P("@VendorId", vendorId)).FirstOrDefault();
                if (vendor == null) return NotFound();
                var contracts = Db.Query(@"SELECT p.*,
                    ISNULL(invoiceSummary.InvoiceCount,0) DirectInvoiceCount,
                    ISNULL(invoiceSummary.InvoicedAmount,0) DirectInvoicedAmount,
                    ISNULL(invoiceSummary.PendingPaymentAmount,0) PendingPaymentAmount,
                    invoiceSummary.InvoiceSummary
                    FROM dbo.vw_ProjectPortfolio p
                    OUTER APPLY (SELECT COUNT(*) InvoiceCount,
                        SUM(CASE WHEN i.InvoiceStatus NOT IN ('Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) InvoicedAmount,
                        SUM(CASE WHEN i.InvoiceStatus NOT IN ('Paid','Settled','Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) PendingPaymentAmount,
                        STUFF((SELECT ', ' + ISNULL(i2.InvoiceNumber,'') + ' [' + ISNULL(i2.InvoiceStatus,'') + '] ' + CONVERT(nvarchar(30),i2.InvoiceAmount)
                            FROM dbo.Invoices i2 WHERE i2.ProjectId=p.ProjectId AND i2.InvoiceStatus<>'Draft' ORDER BY i2.InvoiceId
                            FOR XML PATH(''),TYPE).value('.','nvarchar(max)'),1,2,'') InvoiceSummary
                        FROM dbo.Invoices i WHERE i.ProjectId=p.ProjectId AND i.InvoiceStatus<>'Draft') invoiceSummary
                    WHERE p.VendorId=@VendorId AND p.ProjectType=N'OPEX Contract' AND p.Status<>'Draft'
                    ORDER BY p.ContractEndDate,p.ContractNumber", P("@VendorId", vendorId));
                return Ok(new { vendor = vendor, contracts = contracts });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpGet, Route("projects/{projectId:int}/opex-budgets")]
        public IHttpActionResult OpexContractBudgets(int projectId)
        {
            try
            {
                var project = Db.Query("SELECT ContractBudget FROM dbo.Projects WHERE ProjectId=@ProjectId AND ProjectType=N'OPEX Contract'", P("@ProjectId", projectId)).FirstOrDefault();
                if (project == null) return NotFound();
                return Ok(new { contractBudget = project["ContractBudget"], budgets = OpexBudgetRows(projectId), history = Db.Query("SELECT BudgetYear,PreviousAnnualBudget,AnnualBudget,PreviousCarryForwardAmount,CarryForwardAmount,PreviousReturnedAmount,ReturnedAmount,ChangedUtc,ChangedBy FROM dbo.OpexContractBudgetHistory WHERE ProjectId=@ProjectId ORDER BY ChangedUtc DESC,BudgetHistoryId DESC", P("@ProjectId", projectId)) });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("projects/{projectId:int}/opex-budgets")]
        public IHttpActionResult SaveOpexContractBudget(int projectId, OpexContractBudgetRequest value)
        {
            if (value == null) return BadRequest("Annual OPEX budget details are required.");
            if (value.BudgetYear < 2000 || value.BudgetYear > 2100) return BadRequest("Budget year must be between 2000 and 2100.");
            if (value.AnnualBudget < 0 || value.CarryForwardAmount < 0 || value.ReturnedAmount < 0) return BadRequest("Budget, carry-forward, and returned amounts cannot be negative.");
            try
            {
                Db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
                    DECLARE @ContractBudget DECIMAL(19,2),@Utilized DECIMAL(19,2),@OtherAnnualBudget DECIMAL(19,2),
                        @OldAnnualBudget DECIMAL(19,2),@OldCarryForward DECIMAL(19,2),@OldReturned DECIMAL(19,2);
                    SELECT @ContractBudget=ContractBudget FROM dbo.Projects WITH(UPDLOCK,HOLDLOCK) WHERE ProjectId=@ProjectId AND ProjectType=N'OPEX Contract';
                    IF @ContractBudget IS NULL THROW 50090,'OPEX Contract was not found or has no contract budget.',1;
                    SELECT @Utilized=ISNULL(SUM(InvoiceAmount),0) FROM dbo.Invoices WHERE ProjectId=@ProjectId AND YEAR(InvoiceDate)=@BudgetYear AND InvoiceStatus NOT IN ('Rejected','Draft');
                    SELECT @OtherAnnualBudget=ISNULL(SUM(AnnualBudget),0) FROM dbo.OpexContractBudgets WITH(UPDLOCK,HOLDLOCK) WHERE ProjectId=@ProjectId AND BudgetYear<>@BudgetYear;
                    IF @OtherAnnualBudget+@AnnualBudget>@ContractBudget THROW 50091,'Annual budgets cannot exceed the OPEX Contract budget.',1;
                    IF @AnnualBudget+@CarryForwardAmount-@ReturnedAmount<@Utilized THROW 50093,'Annual allocation cannot be less than invoices already charged to that year.',1;
                    IF @ReturnedAmount>@AnnualBudget+@CarryForwardAmount-@Utilized THROW 50092,'Returned amount cannot exceed the remaining annual budget.',1;
                    SELECT @OldAnnualBudget=AnnualBudget,@OldCarryForward=CarryForwardAmount,@OldReturned=ReturnedAmount
                    FROM dbo.OpexContractBudgets WITH(UPDLOCK,HOLDLOCK) WHERE ProjectId=@ProjectId AND BudgetYear=@BudgetYear;
                    IF @OldAnnualBudget IS NULL
                        INSERT dbo.OpexContractBudgets(ProjectId,BudgetYear,AnnualBudget,CarryForwardAmount,ReturnedAmount,CreatedBy,UpdatedBy)
                        VALUES(@ProjectId,@BudgetYear,@AnnualBudget,@CarryForwardAmount,@ReturnedAmount,@User,@User);
                    ELSE
                        UPDATE dbo.OpexContractBudgets SET AnnualBudget=@AnnualBudget,CarryForwardAmount=@CarryForwardAmount,ReturnedAmount=@ReturnedAmount,UpdatedUtc=SYSUTCDATETIME(),UpdatedBy=@User
                        WHERE ProjectId=@ProjectId AND BudgetYear=@BudgetYear;
                    INSERT dbo.OpexContractBudgetHistory(ProjectId,BudgetYear,PreviousAnnualBudget,AnnualBudget,PreviousCarryForwardAmount,CarryForwardAmount,PreviousReturnedAmount,ReturnedAmount,ChangedBy)
                    VALUES(@ProjectId,@BudgetYear,@OldAnnualBudget,@AnnualBudget,@OldCarryForward,@CarryForwardAmount,@OldReturned,@ReturnedAmount,@User);
                    COMMIT;",
                    P("@ProjectId", projectId), P("@BudgetYear", value.BudgetYear), P("@AnnualBudget", value.AnnualBudget), P("@CarryForwardAmount", value.CarryForwardAmount), P("@ReturnedAmount", value.ReturnedAmount), P("@User", User.Identity.Name));
                return Ok(OpexBudgetRows(projectId).FirstOrDefault(row => Convert.ToInt32(row["BudgetYear"]) == value.BudgetYear));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        private static List<Dictionary<string, object>> OpexBudgetRows(int projectId)
        {
            return Db.Query(@"SELECT b.OpexContractBudgetId,b.ProjectId,b.BudgetYear,b.AnnualBudget,b.CarryForwardAmount,b.ReturnedAmount,
                ISNULL(usage.Utilized,0) Utilized,ISNULL(usage.PendingPaymentAmount,0) PendingPaymentAmount,
                b.AnnualBudget+b.CarryForwardAmount-b.ReturnedAmount-ISNULL(usage.Utilized,0) Outstanding,
                b.CreatedUtc,b.CreatedBy,b.UpdatedUtc,b.UpdatedBy
                FROM dbo.OpexContractBudgets b
                OUTER APPLY (SELECT SUM(CASE WHEN i.InvoiceStatus NOT IN ('Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) Utilized,
                    SUM(CASE WHEN i.InvoiceStatus NOT IN ('Paid','Settled','Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) PendingPaymentAmount
                    FROM dbo.Invoices i WHERE i.ProjectId=b.ProjectId AND YEAR(i.InvoiceDate)=b.BudgetYear) usage
                WHERE b.ProjectId=@ProjectId ORDER BY b.BudgetYear DESC", P("@ProjectId", projectId));
        }

        [HttpGet, Route("gl-funds")]
        public IHttpActionResult GlFunds()
        {
            try
            {
                var includeInactive = User.IsInRole("Admin") || User.IsInRole("Master");
                return Ok(Db.Query("SELECT GlFundId,GlNumber,GlName,FundAmount,ReservedAmount,AvailableBalance,IsActive,CreatedUtc,CreatedBy,UpdatedUtc,UpdatedBy,IsUsed FROM dbo.vw_GLFundBalances WHERE @includeInactive=1 OR IsActive=1 ORDER BY GlNumber", P("@includeInactive", includeInactive)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpGet, Route("gl-funds/utilization")]
        public IHttpActionResult GlFundUtilization(string glNumber)
        {
            glNumber = (glNumber ?? "").Trim();
            if (glNumber.Length == 0) return BadRequest("GL Number is required.");
            try
            {
                return Ok(Db.Query(@"SELECT
                    p.ProjectId,
                    p.ProjectCode,
                    COALESCE(NULLIF(ji.DemandId,''),NULLIF(p.JiraKey,''),p.ProjectCode) DemandId,
                    p.ProjectName,
                    p.ProjectType,
                    p.ProjectManager,
                    p.BudgetType,
                    bs.ExternalId BudgetSource,
                    bs.Description BudgetSourceDescription,
                    pet.PetId,
                    pet.Code PetCode,
                    pet.Status PetStatus,
                    pet.RequestedAmount PetAmount,
                    pet.Currency PetCurrency,
                    pet.ApprovedUtc,
                    bl.BudgetLineId,
                    bl.PetReference,
                    bl.Vendor,
                    bl.Justification,
                    bl.Cost BudgetLineCost,
                    bl.Cost GLAmount,
                    bl.Currency BudgetLineCurrency,
                    bl.GlNumber,
                    bl.CamId,
                    bl.CamStatus,
                    bl.LpoRequest,
                    bl.LpoStatus,
                    bl.CreatedUtc BudgetLineCreatedUtc,
                    (SELECT ISNULL(SUM(i.InvoiceAmount),0) FROM dbo.Invoices i WHERE i.BudgetLineId=bl.BudgetLineId AND i.InvoiceStatus NOT IN ('Rejected','Draft')) InvoicedAmount,
                    (SELECT ISNULL(SUM(i.InvoiceAmount),0) FROM dbo.Invoices i WHERE i.BudgetLineId=bl.BudgetLineId AND i.InvoiceStatus NOT IN ('Paid','Settled','Rejected','Draft')) PendingPaymentAmount,
                    CAST(NULL AS nvarchar(100)) ContractNumber
                FROM dbo.BudgetLines bl
                JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
                LEFT JOIN dbo.BudgetSources bs ON bs.BudgetSourceId=p.BudgetSourceId
                LEFT JOIN dbo.JiraIssues ji ON ji.JiraKey=p.JiraKey
                WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(@GlNumber)))
                    AND ISNULL(bl.Status,'Active')<>'Draft'
                    AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled')
                    AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
                    AND ISNULL(pet.Status,'')<>'Draft'
                    AND ISNULL(p.Status,'')<>'Draft'
                UNION ALL
                SELECT p.ProjectId,p.ProjectCode,COALESCE(NULLIF(ji.DemandId,''),NULLIF(p.JiraKey,''),p.ProjectCode),p.ProjectName,p.ProjectType,p.ProjectManager,p.BudgetType,
                    bs.ExternalId,bs.Description,CAST(NULL AS int),CAST(NULL AS nvarchar(50)),p.ContractStatus,p.ContractBudget,CAST('AED' AS char(3)),CAST(NULL AS datetime2),CAST(NULL AS int),
                    p.ContractNumber,v.Name,p.ContractDescription,p.ContractBudget,p.ContractBudget,CAST('AED' AS char(3)),p.ContractGlNumber,p.MemoCamId,p.MemoCamStatus,p.LpoSoNumber,p.ContractStatus,p.CreatedUtc,
                    ISNULL(invoiceSummary.InvoicedAmount,0),ISNULL(invoiceSummary.PendingPaymentAmount,0),p.ContractNumber
                FROM dbo.Projects p
                LEFT JOIN dbo.BudgetSources bs ON bs.BudgetSourceId=p.BudgetSourceId
                LEFT JOIN dbo.JiraIssues ji ON ji.JiraKey=p.JiraKey
                LEFT JOIN dbo.Vendors v ON v.VendorId=p.VendorId
                OUTER APPLY (SELECT
                    SUM(CASE WHEN i.InvoiceStatus NOT IN ('Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) InvoicedAmount,
                    SUM(CASE WHEN i.InvoiceStatus NOT IN ('Paid','Settled','Rejected','Draft') THEN i.InvoiceAmount ELSE 0 END) PendingPaymentAmount
                    FROM dbo.Invoices i WHERE i.ProjectId=p.ProjectId) invoiceSummary
                WHERE p.ProjectType=N'OPEX Contract' AND p.Status<>'Draft'
                    AND UPPER(LTRIM(RTRIM(ISNULL(p.ContractGlNumber,''))))=UPPER(LTRIM(RTRIM(@GlNumber)))
                ORDER BY ProjectCode,PetCode,BudgetLineId,ContractNumber", P("@GlNumber", glNumber)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("gl-funds")]
        public IHttpActionResult SaveGlFund(GlFundRequest value)
        {
            if (value == null) return BadRequest("GL details are required.");
            try
            {
                return Ok(Db.Query("EXEC dbo.sp_SaveGLFund @GLFundId,@GlNumber,@GlName,@FundAmount,@IsActive,@User", P("@GLFundId", value.GlFundId), P("@GlNumber", value.GlNumber), P("@GlName", value.GlName), P("@FundAmount", value.FundAmount), P("@IsActive", value.IsActive), P("@User", User.Identity.Name)).FirstOrDefault());
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("vendors")]
        public IHttpActionResult SaveVendor(VendorRequest value)
        {
            if (value == null) return BadRequest("Vendor details are required.");
            value.Name = (value.Name ?? "").Trim();
            if (value.Name.Length == 0) return BadRequest("Vendor name is required.");
            try
            {
                return Ok(Db.Query(@"DECLARE @SavedVendorId INT = NULLIF(@VendorId,0);
                    IF EXISTS(SELECT 1 FROM dbo.Vendors WHERE UPPER(LTRIM(RTRIM(Name)))=UPPER(@Name) AND (@SavedVendorId IS NULL OR VendorId<>@SavedVendorId)) THROW 50038,'Vendor already exists.',1;
                    IF @SavedVendorId IS NULL
                    BEGIN INSERT dbo.Vendors(Name,IsActive) VALUES(@Name,@IsActive); SET @SavedVendorId=CONVERT(INT,SCOPE_IDENTITY()); END
                    ELSE UPDATE dbo.Vendors SET Name=@Name,IsActive=@IsActive,UpdatedUtc=SYSUTCDATETIME() WHERE VendorId=@SavedVendorId;
                    SELECT VendorId,Name,IsActive,CreatedUtc,UpdatedUtc FROM dbo.Vendors WHERE VendorId=@SavedVendorId",
                    P("@VendorId", value.VendorId ?? 0), P("@Name", value.Name), P("@IsActive", value.IsActive)).FirstOrDefault());
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpDelete, Route("vendors/{vendorId:int}")]
        public IHttpActionResult DeleteVendor(int vendorId)
        {
            try
            {
                Db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
                    IF NOT EXISTS(SELECT 1 FROM dbo.Vendors WITH (UPDLOCK,HOLDLOCK) WHERE VendorId=@VendorId)
                        THROW 50072,'Vendor was not found.',1;
                    IF EXISTS(SELECT 1 FROM dbo.Projects WITH (UPDLOCK,HOLDLOCK) WHERE VendorId=@VendorId)
                        THROW 50073,'Vendor is assigned to an OPEX Contract and cannot be deleted. Deactivate it instead.',1;
                    DELETE dbo.Vendors WHERE VendorId=@VendorId;
                    COMMIT;", P("@VendorId", vendorId));
                return Ok();
            }
            catch (SqlException ex)
            {
                if (ex.Number == 50072) return NotFound();
                if (ex.Number == 50073 || ex.Number == 547) return BadRequest("Vendor is assigned to an OPEX Contract and cannot be deleted. Deactivate it instead.");
                return BadRequest(ex.Message);
            }
        }

        private const string PlatformSelect = @"SELECT pl.PlatformId,pl.Name,pl.Description,pl.Department,pl.IsActive,pl.CreatedUtc,pl.CreatedBy,pl.UpdatedUtc,pl.UpdatedBy,
            (SELECT COUNT(*) FROM dbo.Projects p WHERE p.PlatformId=pl.PlatformId) ContractCount
            FROM dbo.Platforms pl";

        [HttpGet, Route("platforms")]
        public IHttpActionResult Platforms()
        {
            try
            {
                var includeInactive = User.IsInRole("Admin") || User.IsInRole("Master");
                return Ok(Db.Query(PlatformSelect + " WHERE @includeInactive=1 OR pl.IsActive=1 ORDER BY pl.Name", P("@includeInactive", includeInactive)));
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("platforms")]
        public IHttpActionResult SavePlatform(PlatformRequest value)
        {
            if (value == null) return BadRequest("Platform details are required.");
            value.Name = (value.Name ?? "").Trim();
            value.Description = (value.Description ?? "").Trim();
            value.Department = (value.Department ?? "").Trim();
            if (string.Equals(value.Department, "EAIS", StringComparison.OrdinalIgnoreCase)) value.Department = "EA&I";
            if (value.Name.Length == 0) return BadRequest("Platform name is required.");
            if (value.Name.Length > 200) return BadRequest("Platform name cannot exceed 200 characters.");
            if (value.Description.Length > 500) return BadRequest("Description cannot exceed 500 characters.");
            if (value.Department.Length > 200) return BadRequest("Department cannot exceed 200 characters.");
            try
            {
                return Ok(Db.Query(@"DECLARE @SavedPlatformId INT = NULLIF(@PlatformId,0);
                    IF @SavedPlatformId IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.Platforms WHERE PlatformId=@SavedPlatformId) THROW 50070,'Platform was not found.',1;
                    IF EXISTS(SELECT 1 FROM dbo.Platforms WHERE NormalizedName=UPPER(@Name) AND (@SavedPlatformId IS NULL OR PlatformId<>@SavedPlatformId)) THROW 50071,'Platform already exists.',1;
                    IF @SavedPlatformId IS NULL
                    BEGIN INSERT dbo.Platforms(Name,Description,Department,IsActive,CreatedBy,UpdatedBy) VALUES(@Name,NULLIF(@Description,''),NULLIF(@Department,''),@IsActive,@User,@User); SET @SavedPlatformId=CONVERT(INT,SCOPE_IDENTITY()); END
                    ELSE UPDATE dbo.Platforms SET Name=@Name,Description=NULLIF(@Description,''),Department=NULLIF(@Department,''),IsActive=@IsActive,UpdatedUtc=SYSUTCDATETIME(),UpdatedBy=@User WHERE PlatformId=@SavedPlatformId;
                    " + PlatformSelect + " WHERE pl.PlatformId=@SavedPlatformId",
                    P("@PlatformId", value.PlatformId ?? 0), P("@Name", value.Name), P("@Description", value.Description), P("@Department", value.Department), P("@IsActive", value.IsActive), P("@User", User.Identity.Name)).FirstOrDefault());
            }
            catch (SqlException ex) { return BadRequest(ex.Number == 2601 || ex.Number == 2627 ? "Platform already exists." : ex.Message); }
        }

        [HttpGet, Route("pets/{petId:int}/history")]
        public IHttpActionResult History(int petId)
        {
            return Ok(Db.Query("EXEC dbo.sp_GetWorkflowHistory @id", new SqlParameter("@id", petId)));
        }

        private bool IsApproverOnly()
        {
            return User != null && User.IsInRole("Approver") && !User.IsInRole("Reviewer") && !User.IsInRole("Admin") && !User.IsInRole("Master");
        }

        private IHttpActionResult RejectApproverWrite()
        {
            return Content(HttpStatusCode.Forbidden, "Approver can view only.");
        }

        private static string NormalizeBudgetType(string value)
        {
            var budgetType = (value ?? "").Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(budgetType)) return null;
            if (budgetType != "CAPEX" && budgetType != "OPEX") throw new ArgumentException("Select CAPEX or OPEX.");
            return budgetType;
        }

        private static string PlainProjectSize(string value)
        {
            return Convert.ToString(value ?? "").Split('|')[0];
        }

        private static string ProjectSizeForLegacyDatabase(ProjectRequest value)
        {
            var size = PlainProjectSize(value.ProjectSize);
            var scores = EncodedProjectSizingScores(value.ProjectSizingScores);
            return string.IsNullOrWhiteSpace(scores) ? size : size + "|" + scores;
        }

        private static string EncodedProjectSizingScores(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try
            {
                var scores = JObject.Parse(json);
                var keys = new[] { "technical", "regulatory", "stakeholder", "resource", "scale", "interdependencies", "budget" };
                var values = keys.Select(key => Convert.ToInt32(scores[key] ?? 0)).ToArray();
                return values.Any(value => value > 0) ? string.Join(",", values) : null;
            }
            catch
            {
                return null;
            }
        }

        private static void ValidateBudgetSourceSelection(string budgetType, int? budgetSourceId)
        {
            if (string.IsNullOrWhiteSpace(budgetType) && !budgetSourceId.HasValue) return;
            if (string.IsNullOrWhiteSpace(budgetType) || !budgetSourceId.HasValue) throw new ArgumentException("Select CAPEX or OPEX and a matching budget source.");
            var source = Db.Query("SELECT BudgetSourceId FROM dbo.BudgetSources WHERE BudgetSourceId=@BudgetSourceId AND BudgetType=@BudgetType", P("@BudgetSourceId", budgetSourceId), P("@BudgetType", budgetType)).FirstOrDefault();
            if (source == null) throw new ArgumentException("Budget source does not match CAPEX/OPEX selection.");
        }

        private static void EnsureProjectBudgetSelection(PetRequest value)
        {
            var project = Db.Query("SELECT BudgetType,BudgetSourceId,ProjectType,Status FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault();
            if (project == null) throw new ArgumentException("Project was not found.");
            if (string.Equals(Convert.ToString(project["Status"]), "Draft", StringComparison.OrdinalIgnoreCase) && !value.SaveAsDraft) throw new ArgumentException("Complete the project registration before submitting a PET.");
            var currentType = Convert.ToString(project["BudgetType"]);
            var currentSource = project["BudgetSourceId"] == null || project["BudgetSourceId"] == DBNull.Value ? (int?)null : Convert.ToInt32(project["BudgetSourceId"]);
            if (!string.IsNullOrWhiteSpace(currentType) && currentSource.HasValue) return;
            if (value.SaveAsDraft && !value.BudgetSourceId.HasValue && !currentSource.HasValue) return;
            var budgetType = NormalizeBudgetType(value.BudgetType);
            if (value.SaveAsDraft && string.IsNullOrWhiteSpace(budgetType) && !value.BudgetSourceId.HasValue) return;
            if (OpexContract.IsProjectType(Convert.ToString(project["ProjectType"])) && budgetType != "OPEX") throw new ArgumentException("OPEX Contract budget type must be OPEX.");
            ValidateBudgetSourceSelection(budgetType, value.BudgetSourceId);
            Db.Execute("UPDATE dbo.Projects SET BudgetType=@BudgetType,BudgetSourceId=@BudgetSourceId,UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId AND (BudgetType IS NULL OR BudgetSourceId IS NULL)", P("@BudgetType", budgetType), P("@BudgetSourceId", value.BudgetSourceId), P("@ProjectId", value.ProjectId));
        }

        private static string DuplicateProjectRegistrationMessage(ProjectRequest value)
        {
            if (value == null || value.ProjectId.HasValue) return null;
            Dictionary<string, object> existing;
            if (value.IsOpexContract && !string.IsNullOrWhiteSpace(value.ContractNumber))
            {
                existing = Db.Query("SELECT TOP 1 ProjectCode FROM dbo.Projects WHERE ProjectType=@Type AND UPPER(LTRIM(RTRIM(ISNULL(ContractNumber,''))))=UPPER(LTRIM(RTRIM(@ContractNumber)))", P("@Type", OpexContract.ProjectTypeName), P("@ContractNumber", value.ContractNumber)).FirstOrDefault();
            }
            else if (value.IsJira && !string.IsNullOrWhiteSpace(value.JiraKey))
            {
                existing = Db.Query("SELECT TOP 1 ProjectCode FROM dbo.Projects WHERE UPPER(LTRIM(RTRIM(ISNULL(JiraKey,''))))=UPPER(LTRIM(RTRIM(@JiraKey)))", P("@JiraKey", value.JiraKey)).FirstOrDefault();
            }
            else
            {
                existing = Db.Query("SELECT TOP 1 ProjectCode FROM dbo.Projects WHERE LOWER(LTRIM(RTRIM(ProjectName)))=LOWER(LTRIM(RTRIM(@ProjectName)))", P("@ProjectName", value.ProjectName)).FirstOrDefault();
            }
            return existing == null ? null : (value.IsOpexContract ? "This contract number is already registered as " : "This project is already registered as ") + Convert.ToString(existing["ProjectCode"]) + ".";
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("projects")]
        public IHttpActionResult SaveProject(ProjectRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            if (value == null || string.IsNullOrWhiteSpace(value.ProjectName)) return BadRequest("Project name is required.");
            try
            {
                var completingDraft = value.ProjectId.HasValue && Db.Query("SELECT ProjectId FROM dbo.Projects WHERE ProjectId=@ProjectId AND Status='Draft'", P("@ProjectId", value.ProjectId)).Any();
                if (value.SaveAsDraft && value.ProjectId.HasValue && !completingDraft) return BadRequest("Only a new or existing draft project can be saved as draft.");
                var requireRegistrationDetails = !value.SaveAsDraft && (!value.ProjectId.HasValue || completingDraft);
                PreserveRegisteredProjectIdentity(value);
                ApplyOpexContractRules(value, requireRegistrationDetails);
                ValidatePlatformSelection(value, requireRegistrationDetails);
                if (requireRegistrationDetails && !value.IsOpexContract &&
                    (string.IsNullOrWhiteSpace(value.AccountableExecLead) || string.IsNullOrWhiteSpace(value.AccountableExec)))
                    return BadRequest("Accountable Exec Lead and Accountable Executive are required.");
                var duplicate = DuplicateProjectRegistrationMessage(value);
                if (duplicate != null) return BadRequest(duplicate);
                value.BudgetType = NormalizeBudgetType(value.BudgetType);
                if (!value.SaveAsDraft || value.BudgetSourceId.HasValue) ValidateBudgetSourceSelection(value.BudgetType, value.BudgetSourceId);
                var requiresPet = true;
                var skipReview = false;
                var workflowFlags = Db.Query("SELECT CASE WHEN COL_LENGTH('dbo.Projects','RequiresPet') IS NOT NULL AND COL_LENGTH('dbo.Projects','SkipReview') IS NOT NULL THEN 1 ELSE 0 END HasWorkflowFlags").FirstOrDefault();
                if (value.ProjectId.HasValue && workflowFlags != null && Convert.ToInt32(workflowFlags["HasWorkflowFlags"]) == 1)
                {
                    var existing = Db.Query("SELECT RequiresPet,SkipReview FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault();
                    if (existing != null && existing["RequiresPet"] != null) requiresPet = Convert.ToBoolean(existing["RequiresPet"]);
                    if (existing != null && existing["SkipReview"] != null) skipReview = Convert.ToBoolean(existing["SkipReview"]);
                }
                if (value.IsOpexContract) { requiresPet = false; skipReview = true; }
                var previousProject = value.ProjectId.HasValue
                    ? Db.Query("SELECT * FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId.Value)).FirstOrDefault()
                    : null;
                var rows = SaveProjectWithAvailableParameters(value, requiresPet, skipReview, User.Identity.Name);
                var saved = rows.FirstOrDefault();
                var projectId = SavedProjectId(saved, value.ProjectId);
                PersistProjectSizing(projectId, value, User.Identity.Name);
                if (projectId.HasValue && value.IsOpexContract) PersistOpexContract(projectId.Value, value);
                if (projectId.HasValue)
                {
                    Db.Execute("UPDATE dbo.Projects SET CreatedBy=COALESCE(CreatedBy,RequestorEmail),UpdatedBy=@User,UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId", P("@User", User.Identity.Name), P("@ProjectId", projectId.Value));
                    var currentProject = Db.Query("SELECT * FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", projectId.Value)).FirstOrDefault();
                    RecordAudit("Project", projectId.Value, value.ProjectId.HasValue ? "Update" : "Create", User.Identity.Name, value.ProjectName, previousProject, currentProject);
                }
                return Ok(RefreshedProject(projectId) ?? saved);
            }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        private static int? SavedProjectId(Dictionary<string, object> saved, int? fallback)
        {
            if (saved != null && saved.ContainsKey("ProjectId") && saved["ProjectId"] != null && saved["ProjectId"] != DBNull.Value) return Convert.ToInt32(saved["ProjectId"]);
            return fallback;
        }

        private static List<Dictionary<string, object>> SaveProjectWithAvailableParameters(ProjectRequest value, bool requiresPet, bool skipReview, string userEmail)
        {
            var availableParameters = new HashSet<string>(
                Db.Query("SELECT name ParameterName FROM sys.parameters WHERE object_id=OBJECT_ID(N'dbo.sp_SaveProject')")
                    .Select(row => Convert.ToString(row["ParameterName"])),
                StringComparer.OrdinalIgnoreCase);
            if (!availableParameters.Contains("@ProjectId") || !availableParameters.Contains("@IsJira") || !availableParameters.Contains("@Name") || !availableParameters.Contains("@User"))
                throw new ArgumentException("The project save procedure is missing required parameters. Apply the latest database migrations.");
            if (value.SaveAsDraft && !availableParameters.Contains("@SaveAsDraft"))
                throw new ArgumentException("Saving projects as drafts requires the latest database migration.");

            var arguments = new List<string>();
            var parameters = new List<SqlParameter>();
            Action<string, object> addParameter = (name, parameterValue) =>
            {
                if (!availableParameters.Contains(name)) return;
                arguments.Add(name + "=" + name);
                parameters.Add(P(name, parameterValue));
            };
            addParameter("@ProjectId", value.ProjectId);
            addParameter("@IsJira", value.IsJira);
            addParameter("@JiraKey", value.JiraKey);
            addParameter("@Name", value.ProjectName);
            addParameter("@Type", value.ProjectType);
            addParameter("@Lead", value.AccountableExecLead ?? "");
            addParameter("@Executive", value.AccountableExec ?? "");
            addParameter("@Sme", value.SmeLead);
            addParameter("@Size", availableParameters.Contains("@SizingScores") ? PlainProjectSize(value.ProjectSize) : ProjectSizeForLegacyDatabase(value));
            addParameter("@SizingScores", value.ProjectSizingScores);
            addParameter("@Manager", value.ProjectManager);
            addParameter("@BudgetType", value.BudgetType);
            addParameter("@BudgetSource", value.BudgetSourceId);
            addParameter("@RequiresPet", requiresPet);
            addParameter("@SkipReview", skipReview);
            addParameter("@User", userEmail);
            addParameter("@SaveAsDraft", value.SaveAsDraft);
            return Db.Query("EXEC dbo.sp_SaveProject " + string.Join(",", arguments), parameters.ToArray());
        }

        private static void RecordAudit(string entityType, int entityId, string action, string user, string detail)
        {
            RecordAudit(entityType, entityId, action, user, detail, null, null);
        }

        private static void RecordAudit(string entityType, int entityId, string action, string user, string detail, object oldValue, object newValue)
        {
            Db.Execute("INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail,Detail,OldValue,NewValue) VALUES(@EntityType,@EntityId,@Action,@User,@Detail,@OldValue,@NewValue)",
                P("@EntityType", entityType), P("@EntityId", entityId), P("@Action", action), P("@User", user), P("@Detail", detail),
                P("@OldValue", oldValue == null ? null : JsonConvert.SerializeObject(oldValue)),
                P("@NewValue", newValue == null ? null : JsonConvert.SerializeObject(newValue)));
        }

        private static void PersistProjectSizing(int? projectId, ProjectRequest value, string userName)
        {
            if (!projectId.HasValue) return;
            var result = Db.Query(@"DECLARE @Affected int;
                IF COL_LENGTH('dbo.Projects','ProjectSizingScores') IS NULL
                BEGIN
                    UPDATE dbo.Projects SET ProjectSize=@LegacyProjectSize,UpdatedUtc=SYSUTCDATETIME()
                    WHERE ProjectId=@ProjectId AND (RequestorEmail=@User OR EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name='Master'));
                    SET @Affected=@@ROWCOUNT;
                END
                ELSE
                BEGIN
                    UPDATE dbo.Projects SET ProjectSize=@LegacyProjectSize,ProjectSizingScores=@ProjectSizingScores,UpdatedUtc=SYSUTCDATETIME()
                    WHERE ProjectId=@ProjectId AND (RequestorEmail=@User OR EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name='Master'));
                    SET @Affected=@@ROWCOUNT;
                END
                SELECT @Affected Affected;",
                P("@ProjectId", projectId.Value), P("@ProjectSize", PlainProjectSize(value.ProjectSize)), P("@LegacyProjectSize", ProjectSizeForLegacyDatabase(value)), P("@ProjectSizingScores", value.ProjectSizingScores), P("@User", userName));
            if (result.Count == 0 || Convert.ToInt32(result[0]["Affected"] ?? 0) == 0) throw new ArgumentException("Project was not updated. Refresh the dashboard and confirm you have permission to edit this project.");
        }

        private static Dictionary<string, object> RefreshedProject(int? projectId)
        {
            if (!projectId.HasValue) return null;
            return Db.Query("SELECT TOP 1 * FROM dbo.vw_ProjectPortfolio WHERE ProjectId=@ProjectId", P("@ProjectId", projectId.Value)).FirstOrDefault();
        }

        private static void PreserveRegisteredProjectIdentity(ProjectRequest value)
        {
            if (value == null || !value.ProjectId.HasValue) return;
            var existing = Db.Query("SELECT IsJira,JiraKey FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault();
            if (existing == null) return;
            value.IsJira = Convert.ToBoolean(existing["IsJira"]);
            value.JiraKey = Convert.ToString(existing["JiraKey"]);
        }

        private static void ApplyOpexContractRules(ProjectRequest value, bool requireRegistrationDetails)
        {
            if (value.ProjectId.HasValue)
            {
                var existing = Db.Query("SELECT ProjectType FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault();
                if (existing != null) value.IsOpexContract = OpexContract.IsProjectType(Convert.ToString(existing["ProjectType"]));
            }
            if (value.IsOpexContract)
            {
                value.ProjectType = OpexContract.ProjectTypeName;
                value.ProjectSize = null;
                value.ProjectSizingScores = null;
                value.ProjectManager = null;
                if (!value.ProjectId.HasValue)
                {
                    value.IsJira = false;
                    value.JiraKey = null;
                }
                if (!string.IsNullOrWhiteSpace(value.BudgetType) && !value.BudgetType.Trim().Equals("OPEX", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("OPEX Contract budget type must be OPEX.");
                ValidateOpexContractDetails(value, requireRegistrationDetails);
            }
            else if (OpexContract.IsProjectType(value.ProjectType))
            {
                throw new ArgumentException("Project type \"" + OpexContract.ProjectTypeName + "\" is reserved. Use Register OPEX Contract instead.");
            }
        }

        private static void ValidateOpexContractDetails(ProjectRequest value, bool requireRegistrationDetails)
        {
            if (value.SaveAsDraft && string.IsNullOrWhiteSpace(value.ContractNumber)) throw new ArgumentException("Contract number is required to identify the draft.");
            if (requireRegistrationDetails)
            {
                if (!value.VendorId.HasValue) throw new ArgumentException("Vendor is required.");
                if (string.IsNullOrWhiteSpace(value.ContractNumber)) throw new ArgumentException("Contract number is required.");
                if (!value.ContractStartDate.HasValue || !value.ContractEndDate.HasValue) throw new ArgumentException("Contract start and end dates are required.");
                if (!value.ContractBudget.HasValue) throw new ArgumentException("Contract budget is required.");
            }
            if (value.ContractStartDate.HasValue && value.ContractEndDate.HasValue && value.ContractEndDate.Value.Date < value.ContractStartDate.Value.Date) throw new ArgumentException("Contract end date cannot be before the start date.");
            if (value.ContractBudget.HasValue && value.ContractBudget.Value < 0) throw new ArgumentException("Contract budget cannot be negative.");
            value.ContractNumber = string.IsNullOrWhiteSpace(value.ContractNumber) ? null : value.ContractNumber.Trim();
            value.ContractGlNumber = string.IsNullOrWhiteSpace(value.ContractGlNumber) ? null : value.ContractGlNumber.Trim().ToUpperInvariant();
            if (value.ContractGlNumber != null)
            {
                if (value.ContractGlNumber.Length > 50) throw new ArgumentException("Contract GL Number cannot exceed 50 characters.");
                var gl = Db.Query(@"SELECT g.IsActive,CAST(CASE WHEN EXISTS(SELECT 1 FROM dbo.Projects p WHERE p.ProjectId=@ProjectId AND UPPER(LTRIM(RTRIM(p.ContractGlNumber)))=@GlNumber) THEN 1 ELSE 0 END AS bit) IsCurrent
                    FROM dbo.GLFunds g WHERE UPPER(LTRIM(RTRIM(g.GlNumber)))=@GlNumber", P("@ProjectId", value.ProjectId), P("@GlNumber", value.ContractGlNumber)).FirstOrDefault();
                if (gl == null) throw new ArgumentException("Contract GL Number must exist in GL Management.");
                if (!Convert.ToBoolean(gl["IsActive"]) && !Convert.ToBoolean(gl["IsCurrent"])) throw new ArgumentException("Selected contract GL is inactive. Choose an active GL.");
            }
            value.ContractStatus = string.IsNullOrWhiteSpace(value.ContractStatus) ? "Open" : value.ContractStatus.Trim();
            if (value.ContractStatus != "Open" && value.ContractStatus != "Closed") throw new ArgumentException("Contract status must be Open or Closed.");
            var camStatuses = new[] { "Memo in Progress", "Memo Approved" };
            if (!string.IsNullOrWhiteSpace(value.MemoCamStatus) && !camStatuses.Contains(value.MemoCamStatus)) throw new ArgumentException("Select a valid CAM status.");
        }

        private static void PersistOpexContract(int projectId, ProjectRequest value)
        {
            var vendor = value.VendorId.HasValue ? Db.Query("SELECT IsActive FROM dbo.Vendors WHERE VendorId=@VendorId", P("@VendorId", value.VendorId)).FirstOrDefault() : null;
            if (value.VendorId.HasValue && vendor == null) throw new ArgumentException("Selected vendor was not found.");
            if (value.ContractStatus == "Closed")
            {
                var unpaid = Db.Query(@"SELECT TOP 1 i.InvoiceId FROM dbo.Invoices i
                    LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId
                    LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                    WHERE (i.ProjectId=@ProjectId OR pet.ProjectId=@ProjectId) AND i.InvoiceStatus<>N'Draft' AND (i.InvoiceStatus<>N'Paid' OR i.PaymentDate IS NULL)", P("@ProjectId", projectId)).FirstOrDefault();
                if (unpaid != null) throw new ArgumentException("The contract cannot be closed until all invoices are Paid and have a payment date.");
            }
            Db.Execute(@"UPDATE dbo.Projects SET PlatformId=@PlatformId,VendorId=@VendorId,ContractNumber=@ContractNumber,
                ContractStartDate=@StartDate,ContractEndDate=@EndDate,ContractBudget=@ContractBudget,ContractGlNumber=@GlNumber,
                MemoCamId=@MemoCamId,MemoCamStatus=@MemoCamStatus,LpoSoNumber=@LpoSoNumber,ContractDescription=@Description,
                ContractStatus=@ContractStatus,ContractClosedDate=CASE WHEN @ContractStatus=N'Closed' THEN ISNULL(ContractClosedDate,CONVERT(date,GETDATE())) ELSE NULL END,
                UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId",
                P("@PlatformId", value.PlatformId), P("@VendorId", value.VendorId), P("@ContractNumber", value.ContractNumber),
                P("@StartDate", value.ContractStartDate), P("@EndDate", value.ContractEndDate), P("@ContractBudget", value.ContractBudget),
                P("@GlNumber", value.ContractGlNumber), P("@MemoCamId", value.MemoCamId), P("@MemoCamStatus", value.MemoCamStatus),
                P("@LpoSoNumber", value.LpoSoNumber), P("@Description", value.ContractDescription), P("@ContractStatus", value.ContractStatus), P("@ProjectId", projectId));
        }

        // Platform applies only to OPEX Contracts: required on registration; existing contracts without one can still be edited.
        private static void ValidatePlatformSelection(ProjectRequest value, bool requireRegistrationDetails)
        {
            if (!value.IsOpexContract) { value.PlatformId = null; return; }
            if (!value.PlatformId.HasValue)
            {
                if (requireRegistrationDetails) throw new ArgumentException("Platform is required.");
                return;
            }
            var platform = Db.Query(@"SELECT pl.IsActive,CAST(CASE WHEN EXISTS(SELECT 1 FROM dbo.Projects p WHERE p.ProjectId=@ProjectId AND p.PlatformId=pl.PlatformId) THEN 1 ELSE 0 END AS bit) IsCurrent
                FROM dbo.Platforms pl WHERE pl.PlatformId=@PlatformId", P("@PlatformId", value.PlatformId), P("@ProjectId", value.ProjectId)).FirstOrDefault();
            if (platform == null) throw new ArgumentException("Selected platform was not found.");
            if (!Convert.ToBoolean(platform["IsActive"]) && !Convert.ToBoolean(platform["IsCurrent"])) throw new ArgumentException("Selected platform is inactive. Choose an active platform.");
        }

        [ApiAuthorize("Requestor", "Reviewer", "Approver", "Admin", "Master"), HttpDelete, Route("projects/{projectId:int}")]
        public IHttpActionResult DeleteProject(int projectId)
        {
            return DeleteProjectCore(projectId);
        }

        [ApiAuthorize("Requestor", "Reviewer", "Approver", "Admin", "Master"), HttpPost, Route("projects/{projectId:int}/delete")]
        public IHttpActionResult DeleteProjectPost(int projectId)
        {
            return DeleteProjectCore(projectId);
        }

        private IHttpActionResult DeleteProjectCore(int projectId)
        {
            try { DeleteProjectRow(projectId); return Ok(); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpDelete, Route("pets/{petId:int}")]
        public IHttpActionResult DeletePet(int petId)
        {
            return DeletePetCore(petId);
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("pets/{petId:int}/delete")]
        public IHttpActionResult DeletePetPost(int petId)
        {
            return DeletePetCore(petId);
        }

        private IHttpActionResult DeletePetCore(int petId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try { DeletePetRow(petId); return Ok(); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private void DeleteProjectRow(int projectId)
        {
            Db.Execute(@"
DECLARE @RequestorEmail nvarchar(254);
SELECT @RequestorEmail=RequestorEmail FROM dbo.Projects WHERE ProjectId=@ProjectId;
IF @RequestorEmail IS NULL BEGIN RAISERROR('Project not found.',16,1); RETURN; END;
IF EXISTS(SELECT 1 FROM dbo.PETRequests WHERE ProjectId=@ProjectId) BEGIN RAISERROR('This project has PET requests; delete them first.',16,1); RETURN; END;
IF EXISTS(SELECT 1 FROM dbo.Invoices WHERE ProjectId=@ProjectId) BEGIN RAISERROR('This OPEX Contract has invoices; delete them first.',16,1); RETURN; END;
IF @IsElevated=0 AND UPPER(LTRIM(RTRIM(ISNULL(@RequestorEmail,''))))<>UPPER(LTRIM(RTRIM(ISNULL(@User,'')))) BEGIN RAISERROR('You are not allowed to delete this project.',16,1); RETURN; END;
DELETE FROM dbo.Attachments WHERE EntityType='Project' AND EntityId=@ProjectId;
DELETE FROM dbo.Projects WHERE ProjectId=@ProjectId;",
                P("@ProjectId", projectId),
                P("@User", User.Identity.Name),
                P("@IsElevated", User.IsInRole("Admin") || User.IsInRole("Master") || User.IsInRole("Reviewer") || User.IsInRole("Approver")));
        }

        private void DeletePetRow(int petId)
        {
            Db.Execute(@"
DECLARE @ProjectId int, @Status nvarchar(50), @RequestorEmail nvarchar(254);
SELECT @ProjectId=pet.ProjectId, @Status=pet.Status, @RequestorEmail=p.RequestorEmail
FROM dbo.PETRequests pet
JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
WHERE pet.PetId=@PetId;
IF @ProjectId IS NULL BEGIN RAISERROR('PET not found.',16,1); RETURN; END;
IF @Status NOT IN ('Draft','Pending Review','Sent Back') BEGIN RAISERROR('Only a PET that has not been approved yet can be deleted.',16,1); RETURN; END;
IF @IsElevated=0 AND UPPER(LTRIM(RTRIM(ISNULL(@RequestorEmail,''))))<>UPPER(LTRIM(RTRIM(ISNULL(@User,'')))) BEGIN RAISERROR('You are not allowed to delete this PET.',16,1); RETURN; END;
DELETE FROM dbo.Attachments WHERE EntityType='InvoiceDocument' AND EntityId IN (SELECT i.InvoiceId FROM dbo.Invoices i JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId WHERE bl.PetId=@PetId);
DELETE FROM dbo.Attachments WHERE EntityType IN ('BudgetLineCAM','BudgetLineLPO') AND EntityId IN (SELECT BudgetLineId FROM dbo.BudgetLines WHERE PetId=@PetId);
DELETE FROM dbo.Attachments WHERE EntityType='PET' AND EntityId=@PetId;
DELETE i FROM dbo.Invoices i JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId WHERE bl.PetId=@PetId;
IF OBJECT_ID('dbo.BudgetLineSpendItems','U') IS NOT NULL DELETE bsi FROM dbo.BudgetLineSpendItems bsi JOIN dbo.BudgetLines bl ON bl.BudgetLineId=bsi.BudgetLineId WHERE bl.PetId=@PetId;
DELETE FROM dbo.BudgetLines WHERE PetId=@PetId;
DELETE FROM dbo.SpendItems WHERE PetId=@PetId;
DELETE FROM dbo.WorkflowHistory WHERE PetId=@PetId;
DELETE FROM dbo.PETRequests WHERE PetId=@PetId;
IF NOT EXISTS(SELECT 1 FROM dbo.PETRequests WHERE ProjectId=@ProjectId AND Status NOT IN('Rejected'))
 UPDATE dbo.Projects SET Status=CASE WHEN RequiresPet=0 THEN 'Registered' ELSE 'Active' END, UpdatedUtc=SYSUTCDATETIME() WHERE ProjectId=@ProjectId;",
                P("@PetId", petId),
                P("@User", User.Identity.Name),
                P("@IsElevated", User.IsInRole("Admin") || User.IsInRole("Master")));
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("pets")]
        public IHttpActionResult SavePet(PetRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            if (value == null) return BadRequest("PET details are required.");
            value.Code = (value.Code ?? "").Trim();
            if (value.SaveAsDraft && string.IsNullOrWhiteSpace(value.Code)) return BadRequest("PET code is required to identify the draft.");
            value.Currency = string.IsNullOrWhiteSpace(value.Currency) ? "AED" : value.Currency;
            try
            {
                if (OpexContract.IsProject(value.ProjectId)) return BadRequest("OPEX Contracts do not use PET Requests. Add invoices directly to the contract.");
                if (value.SaveAsDraft && value.PetId.HasValue &&
                    !Db.Query("SELECT PetId FROM dbo.PETRequests WHERE PetId=@PetId AND Status='Draft'", P("@PetId", value.PetId)).Any())
                    return BadRequest("Only a new or existing draft PET can be saved as draft.");
                Dictionary<string, object> previousPet = null;
                if (value.PetId.HasValue)
                {
                    previousPet = Db.Query("SELECT * FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", value.PetId)).FirstOrDefault();
                    if (previousPet == null) return BadRequest("PET request was not found.");
                    var existingStatus = Convert.ToString(previousPet["Status"]).Trim();
                    if (!EditablePetStatus(existingStatus)) return BadRequest("PET requests can be edited only while Draft, Pending Review, or Sent Back.");
                }
                if (!value.SaveAsDraft) PreparePetAssignments(value, previousPet);
                EnsureProjectBudgetSelection(value);
                if (value.SpendItems != null && value.SpendItems.Count > 0)
                {
                    foreach (var item in value.SpendItems) ValidatePetRequiredDropdowns(item);
                    value.RequestedAmount = value.SpendItems.Sum(item => item.FinalAed > 0 ? item.FinalAed : item.AedAmount * (1 + item.ContingencyPercent / 100));
                }
                VendorMaintenance.EnsureVendors(value.VendorName);
                VendorMaintenance.EnsureVendors(value.SpendItems, item => item.Vendor);
                if (!value.SaveAsDraft) AmountValidation.ValidatePetRequestAmount(value.ProjectId, value.PetId, value.RequestedAmount);
                var isSentBack = false;
                if (value.PetId.HasValue)
                {
                    var sentBack = Db.Query("SELECT Status FROM dbo.PETRequests WHERE PetId=@PetId AND Status='Sent Back'", P("@PetId", value.PetId)).FirstOrDefault();
                    isSentBack = sentBack != null;
                    if (isSentBack && string.IsNullOrWhiteSpace(value.Comments)) return BadRequest("Requester comments / amendment notes are required before resubmitting.");
                }
                if (value.SaveAsDraft && isSentBack) return BadRequest("A sent-back PET must be resubmitted through the approval workflow.");
                var saved = SavePetRow(value, isSentBack).FirstOrDefault();
                var petId = value.PetId ?? Convert.ToInt32(saved["PetId"]);
                PersistPetAssignments(petId, value.ReviewerEmail, value.ApproverEmail, value.ReviewRequired, value.SkipApproval, User.Identity.Name, value.SaveAsDraft);
                if (value.SpendItems != null) SyncPetSpendItems(petId, value.SpendItems, User.Identity.Name);
                var workflow = Db.Query("SELECT Status,ReviewRequired,SkipApproval FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
                if (!value.SaveAsDraft && workflow != null && !Convert.ToBoolean(workflow["ReviewRequired"] ?? true) && Convert.ToBoolean(workflow["SkipApproval"] ?? false) &&
                    string.Equals(Convert.ToString(workflow["Status"]), "Pending Approval", StringComparison.OrdinalIgnoreCase))
                    AutoApprovePet(petId, User.Identity.Name);
                var currentPet = Db.Query("SELECT * FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
                RecordAudit("PETRequest", petId, value.PetId.HasValue ? "Update" : "Create", User.Identity.Name, value.Code, previousPet, currentPet);
                return Ok(saved);
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private static void PersistPetAssignments(int petId, string reviewerEmail, string approverEmail, bool? reviewRequired, bool? skipApproval, string actor, bool preserveDraftSelections = false)
        {
            var current = Db.Query("SELECT ReviewerEmail,ApproverEmail,ReviewRequired,SkipApproval FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
            if (current == null) throw new ArgumentException("PET request was not found.");
            var needsReview = reviewRequired.HasValue ? reviewRequired.Value : Convert.ToBoolean(current["ReviewRequired"] ?? true);
            var needsApproval = !(skipApproval.HasValue ? skipApproval.Value : Convert.ToBoolean(current["SkipApproval"] ?? false));
            var reviewer = preserveDraftSelections
                ? (string.IsNullOrWhiteSpace(reviewerEmail) ? null : reviewerEmail.Trim())
                : (string.IsNullOrWhiteSpace(reviewerEmail) ? Convert.ToString(current["ReviewerEmail"]) : reviewerEmail.Trim());
            var approver = preserveDraftSelections
                ? (string.IsNullOrWhiteSpace(approverEmail) ? null : approverEmail.Trim())
                : (string.IsNullOrWhiteSpace(approverEmail) ? Convert.ToString(current["ApproverEmail"]) : approverEmail.Trim());
            if (!preserveDraftSelections && needsReview) ValidateAssignmentUser(reviewer, "Reviewer");
            if (!preserveDraftSelections && needsApproval) ValidateAssignmentUser(approver, "Approver");
            var nextReviewer = preserveDraftSelections || needsReview ? reviewer : null;
            var nextApprover = preserveDraftSelections || needsApproval ? approver : null;
            Db.Execute("UPDATE dbo.PETRequests SET ReviewerEmail=@ReviewerEmail,ApproverEmail=@ApproverEmail,UpdatedBy=@Actor,UpdatedUtc=SYSUTCDATETIME() WHERE PetId=@PetId",
                P("@ReviewerEmail", nextReviewer), P("@ApproverEmail", nextApprover), P("@PetId", petId), P("@Actor", actor));
            RecordAudit("PETRequest", petId, "Assignment", actor, "Reviewer=" + (nextReviewer ?? "") + "; Approver=" + (nextApprover ?? ""),
                new { ReviewerEmail = current["ReviewerEmail"], ApproverEmail = current["ApproverEmail"], ReviewRequired = current["ReviewRequired"], SkipApproval = current["SkipApproval"] },
                new { ReviewerEmail = nextReviewer, ApproverEmail = nextApprover, ReviewRequired = needsReview, SkipApproval = !needsApproval });
        }

        private static void PreparePetAssignments(PetRequest value, Dictionary<string, object> previousPet)
        {
            var project = Db.Query("SELECT AccountableExecLead,AccountableExec,SkipReview,RequiresPet,Status FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault();
            if (project == null) throw new ArgumentException("Project was not found.");
            if (!Convert.ToBoolean(project["RequiresPet"])) throw new ArgumentException("This project does not require PET registration.");
            if (string.Equals(Convert.ToString(project["Status"]), "Draft", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Complete the project registration before submitting a PET.");

            var priorReviewRequired = previousPet == null || previousPet["ReviewRequired"] == null || previousPet["ReviewRequired"] == DBNull.Value
                ? (bool?)null
                : Convert.ToBoolean(previousPet["ReviewRequired"]);
            var priorSkipApproval = previousPet == null || previousPet["SkipApproval"] == null || previousPet["SkipApproval"] == DBNull.Value
                ? (bool?)null
                : Convert.ToBoolean(previousPet["SkipApproval"]);
            var projectSkipsReview = project["SkipReview"] != null && project["SkipReview"] != DBNull.Value && Convert.ToBoolean(project["SkipReview"]);
            var needsReview = value.ReviewRequired ?? priorReviewRequired ?? !projectSkipsReview;
            var needsApproval = !(value.SkipApproval ?? priorSkipApproval ?? false);
            var reviewer = string.IsNullOrWhiteSpace(value.ReviewerEmail)
                ? previousPet == null ? null : Convert.ToString(previousPet["ReviewerEmail"])
                : value.ReviewerEmail.Trim();
            var approver = string.IsNullOrWhiteSpace(value.ApproverEmail)
                ? previousPet == null ? null : Convert.ToString(previousPet["ApproverEmail"])
                : value.ApproverEmail.Trim();

            if (needsReview && string.IsNullOrWhiteSpace(reviewer))
                reviewer = ProjectAssignmentEmail(Convert.ToString(project["AccountableExecLead"]), "Reviewer");
            if (needsApproval && string.IsNullOrWhiteSpace(approver))
                approver = ProjectAssignmentEmail(Convert.ToString(project["AccountableExec"]), "Approver");

            if (needsReview)
            {
                if (string.IsNullOrWhiteSpace(reviewer)) throw new ArgumentException("Select a reviewer, or assign the project's Accountable Exec Lead to an active Reviewer.");
                ValidateAssignmentUser(reviewer, "Reviewer");
            }
            if (needsApproval)
            {
                if (string.IsNullOrWhiteSpace(approver)) throw new ArgumentException("Select an approver, or assign the project's Accountable Executive to an active Approver.");
                ValidateAssignmentUser(approver, "Approver");
            }

            value.ReviewerEmail = needsReview ? reviewer : null;
            value.ApproverEmail = needsApproval ? approver : null;
        }

        private static string ProjectAssignmentEmail(string displayName, string role)
        {
            if (string.IsNullOrWhiteSpace(displayName)) return null;
            var assignedUser = Db.Query(@"SELECT TOP 1 u.Email FROM dbo.Users u
                JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId
                WHERE u.IsActive=1 AND u.PortalAccess=1 AND r.Name=@Role
                  AND LOWER(LTRIM(RTRIM(u.DisplayName)))=LOWER(LTRIM(RTRIM(@DisplayName)))
                ORDER BY u.Email", P("@Role", role), P("@DisplayName", displayName)).FirstOrDefault();
            return assignedUser == null ? null : Convert.ToString(assignedUser["Email"]);
        }

        private static void AutoApprovePet(int petId, string actor)
        {
            var project = Db.Query("SELECT BudgetSourceId FROM dbo.PETRequests pet JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE pet.PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
            if (project == null) throw new ArgumentException("PET request was not found.");
            Db.Execute("EXEC dbo.sp_PetDecision @PetId,@Stage,@Approve,@Comments,@User,@BudgetSourceId,@Decision",
                P("@PetId", petId), P("@Stage", "AutoApproval"), P("@Approve", true), P("@Comments", null), P("@User", actor),
                P("@BudgetSourceId", project["BudgetSourceId"]), P("@Decision", "Approve"));
        }

        private static void ValidateAssignmentUser(string email, string role)
        {
            if (string.IsNullOrWhiteSpace(email)) throw new ArgumentException(role + " is required.");
            var user = Db.Query(@"SELECT TOP 1 u.UserId FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId
                WHERE LOWER(u.Email)=LOWER(@Email) AND u.IsActive=1 AND u.PortalAccess=1 AND r.Name=@Role", P("@Email", email), P("@Role", role)).FirstOrDefault();
            if (user == null) throw new ArgumentException("Selected " + role.ToLowerInvariant() + " is not an active user with the " + role + " role.");
        }

        [ApiAuthorize("Requestor", "Admin", "Master"), HttpPost, Route("pets/{petId:int}/assignment")]
        public IHttpActionResult UpdatePetAssignment(int petId, PetAssignmentRequest value)
        {
            if (value == null) return BadRequest("Reviewer and approver details are required.");
            try
            {
                var pet = Db.Query(@"SELECT pet.Status,pet.ReviewRequired,p.RequestorEmail,p.ProjectType FROM dbo.PETRequests pet JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE pet.PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
                if (pet == null) return NotFound();
                if (OpexContract.IsProjectType(Convert.ToString(pet["ProjectType"]))) return BadRequest("OPEX Contracts do not use PET assignments.");
                if (!string.Equals(Convert.ToString(pet["Status"]), "Pending Review", StringComparison.OrdinalIgnoreCase)) return BadRequest("Assignments can be changed only while the PET is Pending Review.");
                var elevated = User.IsInRole("Admin") || User.IsInRole("Master");
                if (!elevated && !string.Equals(Convert.ToString(pet["RequestorEmail"]), User.Identity.Name, StringComparison.OrdinalIgnoreCase)) return Content(HttpStatusCode.Forbidden, "Only the requester or an Admin can change this assignment.");
                PersistPetAssignments(petId, value.ReviewerEmail, value.ApproverEmail, Convert.ToBoolean(pet["ReviewRequired"] ?? true), null, User.Identity.Name);
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
        }

        private static decimal CurrencyRateToLocal(string code, decimal fallbackRate)
        {
            var currencyCode = string.IsNullOrWhiteSpace(code) ? "AED" : code.Trim().ToUpperInvariant();
            var row = Db.Query("SELECT RateToLocal FROM dbo.Currencies WHERE UPPER(Code)=@Code", P("@Code", currencyCode)).FirstOrDefault();
            if (row != null && row["RateToLocal"] != null)
            {
                var rate = Convert.ToDecimal(row["RateToLocal"]);
                if (rate > 0) return rate;
            }
            return fallbackRate > 0 ? fallbackRate : 1;
        }

        private static void UpdateApprovedPetVendors(int petId, List<SpendItemRequest> items, string vendorName)
        {
            if (items != null && items.Count > 0)
            {
                foreach (var item in items)
                {
                    if (!item.SpendItemId.HasValue) continue;
                    if (string.IsNullOrWhiteSpace(item.Vendor)) throw new ArgumentException("Vendor is required on each PET line.");
                    VendorMaintenance.EnsureVendors(item.Vendor);
                    Db.Execute("UPDATE dbo.SpendItems SET Vendor=@Vendor WHERE PetId=@PetId AND SpendItemId=@SpendItemId", P("@Vendor", item.Vendor), P("@PetId", petId), P("@SpendItemId", item.SpendItemId));
                }
                return;
            }
            if (string.IsNullOrWhiteSpace(vendorName)) throw new ArgumentException("Vendor is required.");
            VendorMaintenance.EnsureVendors(vendorName);
            Db.Execute("UPDATE dbo.SpendItems SET Vendor=@VendorName WHERE PetId=@PetId", P("@VendorName", vendorName), P("@PetId", petId));
        }

        private List<Dictionary<string, object>> SavePetRow(PetRequest value, bool isSentBack)
        {
            var sql = isSentBack ? "EXEC dbo.sp_SavePet @PetId,@ProjectId,@Code,@Amount,@Currency,@User,@VendorName,@Comments,@ReviewRequired,@SkipApproval,@SaveAsDraft" : "EXEC dbo.sp_SavePet @PetId,@ProjectId,@Code,@Amount,@Currency,@User,@VendorName,NULL,@ReviewRequired,@SkipApproval,@SaveAsDraft";
            var parameters = isSentBack
                ? new[] { P("@PetId", value.PetId), P("@ProjectId", value.ProjectId), P("@Code", value.Code), P("@Amount", value.RequestedAmount), P("@Currency", value.Currency), P("@User", User.Identity.Name), P("@VendorName", value.VendorName), P("@Comments", value.Comments), P("@ReviewRequired", value.ReviewRequired), P("@SkipApproval", value.SkipApproval), P("@SaveAsDraft", value.SaveAsDraft) }
                : new[] { P("@PetId", value.PetId), P("@ProjectId", value.ProjectId), P("@Code", value.Code), P("@Amount", value.RequestedAmount), P("@Currency", value.Currency), P("@User", User.Identity.Name), P("@VendorName", value.VendorName), P("@ReviewRequired", value.ReviewRequired), P("@SkipApproval", value.SkipApproval), P("@SaveAsDraft", value.SaveAsDraft) };
            try { return Db.Query(sql, parameters); }
            catch (SqlException ex)
            {
                if (!ProcedureParameterError(ex) || value.SkipApproval == true || value.SaveAsDraft) throw;
                sql = isSentBack ? "EXEC dbo.sp_SavePet @PetId,@ProjectId,@Code,@Amount,@Currency,@User,@VendorName,@Comments" : "EXEC dbo.sp_SavePet @PetId,@ProjectId,@Code,@Amount,@Currency,@User,@VendorName";
                parameters = isSentBack
                    ? new[] { P("@PetId", value.PetId), P("@ProjectId", value.ProjectId), P("@Code", value.Code), P("@Amount", value.RequestedAmount), P("@Currency", value.Currency), P("@User", User.Identity.Name), P("@VendorName", value.VendorName), P("@Comments", value.Comments) }
                    : new[] { P("@PetId", value.PetId), P("@ProjectId", value.ProjectId), P("@Code", value.Code), P("@Amount", value.RequestedAmount), P("@Currency", value.Currency), P("@User", User.Identity.Name), P("@VendorName", value.VendorName) };
                return Db.Query(sql, parameters);
            }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("spend-items")]
        public IHttpActionResult SaveSpendItem(SpendItemRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            if (value == null || string.IsNullOrWhiteSpace(value.Vendor)) return BadRequest("Vendor is required.");
            try { RequireEditablePetStatus(value.PetId); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
            try { ValidatePetRequiredDropdowns(value); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
            EnsureSpendLineId(value);
            VendorMaintenance.EnsureVendors(value.Vendor);
            var foreignAmount = value.Units * value.UnitPrice;
            var rate = CurrencyRateToLocal(value.Currency, value.ExchangeRate);
            value.ExchangeRate = rate;
            var aedAmount = foreignAmount * rate;
            try
            {
                AmountValidation.ValidateSpendItemAmount(value.PetId, value.SpendItemId, aedAmount * (1 + value.ContingencyPercent / 100));
                var previousSpendItem = value.SpendItemId.HasValue
                    ? Db.Query("SELECT * FROM dbo.SpendItems WHERE SpendItemId=@SpendItemId", P("@SpendItemId", value.SpendItemId.Value)).FirstOrDefault()
                    : null;
                var saved = SaveSpendItemRow(value, foreignAmount, aedAmount, User.Identity.Name);
                var spendItemId = value.SpendItemId ?? Convert.ToInt32(saved["SpendItemId"]);
                Db.Execute("UPDATE dbo.SpendItems SET UpdatedBy=@User,UpdatedUtc=SYSUTCDATETIME() WHERE SpendItemId=@Id", P("@User", User.Identity.Name), P("@Id", spendItemId));
                var currentSpendItem = Db.Query("SELECT * FROM dbo.SpendItems WHERE SpendItemId=@SpendItemId", P("@SpendItemId", spendItemId)).FirstOrDefault();
                RecordAudit("SpendItem", spendItemId, value.SpendItemId.HasValue ? "Update" : "Create", User.Identity.Name, value.Description, previousSpendItem, currentSpendItem);
                return Ok(saved);
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
        }

        private static void SyncPetSpendItems(int petId, List<SpendItemRequest> items, string userEmail)
        {
            EnsureSpendLineIds(items);
            var ids = items.Where(item => item.SpendItemId.HasValue).Select(item => item.SpendItemId.Value).Distinct().ToList();
            var parameters = new List<SqlParameter> { P("@PetId", petId) };
            var keepClause = "";
            if (ids.Count > 0)
            {
                var names = ids.Select((id, index) => "@Existing" + index).ToArray();
                for (var index = 0; index < ids.Count; index++) parameters.Add(P(names[index], ids[index]));
                keepClause = " AND s.SpendItemId NOT IN (" + string.Join(",", names) + ")";
            }
            Db.Execute("DELETE s FROM dbo.SpendItems s JOIN dbo.PETRequests pet ON pet.PetId=s.PetId JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE s.PetId=@PetId" + keepClause + " AND (pet.Status IN('Draft','Pending Review','Sent Back') OR (pet.Status='Pending Approval' AND p.SkipReview=1))", parameters.ToArray());
            foreach (var item in items)
            {
                item.PetId = petId;
                VendorMaintenance.EnsureVendors(item.Vendor);
                var foreignAmount = item.Units * item.UnitPrice;
                var exchangeRate = CurrencyRateToLocal(item.Currency, item.ExchangeRate);
                item.ExchangeRate = exchangeRate;
                var aedAmount = foreignAmount * exchangeRate;
                SaveSpendItemRow(item, foreignAmount, aedAmount, userEmail);
            }
        }

        private static void RequireEditablePetStatus(int petId)
        {
            var existing = Db.Query("SELECT Status FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
            if (existing == null) throw new ArgumentException("PET request was not found.");
            if (!EditablePetStatus(Convert.ToString(existing["Status"]))) throw new ArgumentException("PET requests can be edited only while Pending Review or Sent Back.");
        }

        private static bool EditablePetStatus(string status)
        {
            return string.Equals(status, "Draft", StringComparison.OrdinalIgnoreCase) || string.Equals(status, "Pending Review", StringComparison.OrdinalIgnoreCase) || string.Equals(status, "Sent Back", StringComparison.OrdinalIgnoreCase);
        }

        private static void EnsureSpendLineIds(IEnumerable<SpendItemRequest> items)
        {
            var usedLineIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in items.Where(item => item != null))
            {
                var lineId = (item.LineId ?? "").Trim();
                if (string.IsNullOrWhiteSpace(lineId) || usedLineIds.Contains(lineId)) lineId = GeneratedLineId(usedLineIds);
                item.LineId = lineId;
                usedLineIds.Add(lineId);
            }
        }

        private static void EnsureSpendLineId(SpendItemRequest item)
        {
            if (item != null && string.IsNullOrWhiteSpace(item.LineId)) item.LineId = GeneratedLineId(new HashSet<string>(StringComparer.OrdinalIgnoreCase));
        }

        private static string GeneratedLineId(HashSet<string> usedLineIds)
        {
            string lineId;
            do
            {
                lineId = "LINE-" + DateTime.UtcNow.ToString("yyyyMMddHHmmssfff") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpperInvariant();
            } while (usedLineIds.Contains(lineId));
            return lineId;
        }

        private static Dictionary<string, object> SaveSpendItemRow(SpendItemRequest value, decimal foreignAmount, decimal aedAmount, string userEmail)
        {
            try
            {
            return Db.Query("EXEC dbo.sp_SaveSpendItem @Id,@Pet,@Head,@Topic,@Vendor,@CostType,@UnitType,@Units,@UnitPrice,@Currency,@Foreign,@Aed,@Contingency,@Gl,@Department,@Description,@YearlyRecurrence,@LineId,@SrNo,@LineDate,@User", P("@Id", value.SpendItemId), P("@Pet", value.PetId), P("@Head", value.Head), P("@Topic", value.Topic), P("@Vendor", value.Vendor), P("@CostType", value.CostType), P("@UnitType", value.UnitType), P("@Units", value.Units), P("@UnitPrice", value.UnitPrice), P("@Currency", value.Currency), P("@Foreign", foreignAmount), P("@Aed", aedAmount), P("@Contingency", value.ContingencyPercent), P("@Gl", value.GlNumber), P("@Department", value.Department), P("@Description", value.Description), P("@YearlyRecurrence", value.YearlyRecurrence), P("@LineId", value.LineId), P("@SrNo", value.SerialNo), P("@LineDate", value.LineDate), P("@User", userEmail)).FirstOrDefault();
            }
            catch (SqlException ex)
            {
                if (!ProcedureParameterError(ex)) throw;
                return Db.Query("EXEC dbo.sp_SaveSpendItem @Id,@Pet,@Head,@Topic,@Vendor,@CostType,@UnitType,@Units,@UnitPrice,@Currency,@Foreign,@Aed,@Contingency,@Gl", P("@Id", value.SpendItemId), P("@Pet", value.PetId), P("@Head", value.Head), P("@Topic", value.Topic), P("@Vendor", value.Vendor), P("@CostType", value.CostType), P("@UnitType", value.UnitType), P("@Units", value.Units), P("@UnitPrice", value.UnitPrice), P("@Currency", value.Currency), P("@Foreign", foreignAmount), P("@Aed", aedAmount), P("@Contingency", value.ContingencyPercent), P("@Gl", value.GlNumber)).FirstOrDefault();
            }
        }

        private const string OpexContractDecisionMessage = "OPEX Contract PET requests do not go through review or approval.";

        // PETs assigned to users who delegated to the caller (and not already assigned to the caller); the delegator must hold the stage role.
        private List<Dictionary<string, object>> DelegatedApprovalPets()
        {
            try
            {
                return Db.Query(@"SELECT pet.* FROM dbo.PETRequests pet JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
                    CROSS APPLY (SELECT DisplayName FROM dbo.Users WHERE Email=@user) currentUser
                    WHERE LTRIM(RTRIM(ISNULL(p.ProjectType,'')))<>'OPEX Contract'
                    AND NOT ((pet.Status='Pending Review' AND (LOWER(ISNULL(pet.ReviewerEmail,''))=LOWER(@user) OR (ISNULL(pet.ReviewerEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExecLead,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,''))))))
                        OR (pet.Status='Pending Approval' AND (LOWER(ISNULL(pet.ApproverEmail,''))=LOWER(@user) OR (ISNULL(pet.ApproverEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExec,'')))=LTRIM(RTRIM(ISNULL(currentUser.DisplayName,'')))))))
                    AND EXISTS(SELECT 1 FROM dbo.vw_ActiveDelegations d WHERE d.DelegateEmail=@user AND (
                        (d.DelegatorCanReview=1 AND pet.Status='Pending Review' AND (LOWER(ISNULL(pet.ReviewerEmail,''))=LOWER(d.DelegatorEmail) OR (ISNULL(pet.ReviewerEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExecLead,'')))=LTRIM(RTRIM(ISNULL(d.DelegatorName,''))))))
                        OR (d.DelegatorCanApprove=1 AND pet.Status='Pending Approval' AND (LOWER(ISNULL(pet.ApproverEmail,''))=LOWER(d.DelegatorEmail) OR (ISNULL(pet.ApproverEmail,'')='' AND LTRIM(RTRIM(ISNULL(p.AccountableExec,'')))=LTRIM(RTRIM(ISNULL(d.DelegatorName,''))))))))
                    ORDER BY pet.CreatedUtc DESC", P("@user", User.Identity.Name));
            }
            catch (SqlException ex) { if (ex.Number == 208) return new List<Dictionary<string, object>>(); throw; }
        }

        [HttpPost, Route("pets/{petId:int}/review")]
        public IHttpActionResult Review(int petId, DecisionRequest value) { return Decide(petId, "Review", "Reviewer", value); }

        [HttpPost, Route("pets/{petId:int}/approve")]
        public IHttpActionResult Approve(int petId, DecisionRequest value) { return Decide(petId, "Approval", "Approver", value); }

        // Without an active delegation the caller needs the stage role (as before); a delegate acts with the
        // delegator's role and assignment, and sp_PetDecision still enforces every workflow rule.
        private IHttpActionResult Decide(int petId, string stage, string role, DecisionRequest value)
        {
            try
            {
                var actor = User.Identity.Name;
                var onBehalfOf = DelegationController.ResolveOnBehalfOf(petId, stage, actor);
                if (onBehalfOf == null && !User.IsInRole(role)) return Content(HttpStatusCode.Forbidden, "This role cannot perform the action.");
                if (OpexContract.IsPet(petId)) return BadRequest(OpexContractDecisionMessage);
                var validation = ValidateDecision(value, true);
                if (validation != null) return BadRequest(validation);
                if (onBehalfOf == null) ExecutePetDecision(petId, stage, value, actor);
                else ExecutePetDecision(petId, stage, value, onBehalfOf, actor);
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("budget-lines")]
        public IHttpActionResult SaveBudgetLine(BudgetLineRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                if (value == null) return BadRequest("Budget Line details are required.");
                if (value.SaveAsDraft && value.BudgetLineId.HasValue &&
                    !Db.Query("SELECT BudgetLineId FROM dbo.BudgetLines WHERE BudgetLineId=@Id AND Status='Draft'", P("@Id", value.BudgetLineId)).Any())
                    return BadRequest("Only a new or existing draft Budget Line can be saved as draft.");
                var projectType = Db.Query("SELECT p.ProjectType FROM dbo.PETRequests pet JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId WHERE pet.PetId=@PetId", P("@PetId", value.PetId)).FirstOrDefault();
                if (projectType != null && OpexContract.IsProjectType(Convert.ToString(projectType["ProjectType"]))) return BadRequest("OPEX Contracts do not use Budget Lines. Add invoices directly to the contract.");
                if (!value.BudgetLineId.HasValue && !value.SaveAsDraft)
                {
                    var approvedPet = Db.Query("SELECT PetId FROM dbo.PETRequests WHERE PetId=@PetId AND Status='Approved'", P("@PetId", value.PetId)).FirstOrDefault();
                    if (approvedPet == null) return BadRequest("Budget Lines can be added only after the selected PET is approved.");
                }
                object lpoStatus = null;
                Dictionary<string, object> previousBudgetLine = null;
                if (value.BudgetLineId.HasValue)
                {
                    var existing = Db.Query("SELECT * FROM dbo.BudgetLines WHERE BudgetLineId=@Id", P("@Id", value.BudgetLineId)).FirstOrDefault();
                    if (existing != null)
                    {
                        previousBudgetLine = existing;
                        value.PetId = Convert.ToInt32(existing["PetId"]);
                        lpoStatus = existing["LpoStatus"];
                    }
                }
                var sourceSpendItemIds = BudgetLineSourceSpendItemIds(value);
                if (sourceSpendItemIds.Count > 0)
                {
                    ValidateBudgetLineSourceSpendItems(value.PetId, sourceSpendItemIds);
                }
                value.Currency = string.IsNullOrWhiteSpace(value.Currency) ? "AED" : value.Currency.Trim().ToUpperInvariant();
                value.Vendor = value.SaveAsDraft ? (value.Vendor ?? "").Trim() : NormalizeEditableVendor(value.Vendor);
                value.GlNumber = string.IsNullOrWhiteSpace(value.GlNumber) || string.Equals(value.GlNumber.Trim(), "__NO_GL__", StringComparison.OrdinalIgnoreCase) ? null : value.GlNumber.Trim();
                if (!value.SaveAsDraft)
                {
                    ValidateBudgetLineVendorSelection(value.PetId, sourceSpendItemIds, value.Vendor);
                    VendorMaintenance.EnsureVendors(value.Vendor);
                    AmountValidation.ValidateBudgetLineAmount(value.PetId, value.BudgetLineId, value.Cost, sourceSpendItemIds, value.GlNumber);
                }
                else if (value.Cost < 0) return BadRequest("Budget Line amount cannot be negative.");
                var saved = SaveBudgetLineRow(value, lpoStatus);
                var budgetLineId = value.BudgetLineId ?? Convert.ToInt32(saved["BudgetLineId"]);
                if (value.SourceSpendItemIds != null) SyncBudgetLineSourceSpendItems(budgetLineId, sourceSpendItemIds);
                Db.Execute("UPDATE dbo.BudgetLines SET UpdatedBy=@User,UpdatedUtc=SYSUTCDATETIME() WHERE BudgetLineId=@Id", P("@User", User.Identity.Name), P("@Id", budgetLineId));
                var currentBudgetLine = Db.Query("SELECT * FROM dbo.BudgetLines WHERE BudgetLineId=@Id", P("@Id", budgetLineId)).FirstOrDefault();
                RecordAudit("BudgetLine", budgetLineId, value.BudgetLineId.HasValue ? "Update" : "Create", User.Identity.Name, value.Justification, previousBudgetLine, currentBudgetLine);
                return Ok(saved);
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private Dictionary<string, object> SaveBudgetLineRow(BudgetLineRequest value, object lpoStatus)
        {
            try
            {
                return Db.Query("EXEC dbo.sp_SaveBudgetLine @Id,@Pet,@Vendor,@Justification,@Cost,@Currency,@Gl,@PetRef,@CamId,@CamStatus,@CamComments,@LpoRequest,@LpoStatus,@LpoComments,@User,@CamCreatedDate,@CamApprovedDate,@LpoIssueDate,@SaveAsDraft", P("@Id", value.BudgetLineId), P("@Pet", value.PetId), P("@Vendor", value.Vendor ?? ""), P("@Justification", value.Justification), P("@Cost", value.Cost), P("@Currency", value.Currency), P("@Gl", value.GlNumber), P("@PetRef", value.PetReference), P("@CamId", value.CamId), P("@CamStatus", value.CamStatus), P("@CamComments", value.CamComments), P("@LpoRequest", value.LpoRequest), P("@LpoStatus", lpoStatus), P("@LpoComments", value.LpoComments), P("@User", User.Identity.Name), P("@CamCreatedDate", value.CamCreatedDate), P("@CamApprovedDate", value.CamApprovedDate), P("@LpoIssueDate", value.LpoIssueDate), P("@SaveAsDraft", value.SaveAsDraft)).FirstOrDefault();
            }
            catch (SqlException ex)
            {
                if (!ProcedureParameterError(ex) || value.SaveAsDraft) throw;
                return Db.Query("EXEC dbo.sp_SaveBudgetLine @Id,@Pet,@Vendor,@Justification,@Cost,@Currency,@Gl,@PetRef,@CamId,@CamStatus,@CamComments,@LpoRequest,@LpoStatus,@LpoComments,@User", P("@Id", value.BudgetLineId), P("@Pet", value.PetId), P("@Vendor", value.Vendor), P("@Justification", value.Justification), P("@Cost", value.Cost), P("@Currency", value.Currency), P("@Gl", value.GlNumber), P("@PetRef", value.PetReference), P("@CamId", value.CamId), P("@CamStatus", value.CamStatus), P("@CamComments", value.CamComments), P("@LpoRequest", value.LpoRequest), P("@LpoStatus", lpoStatus), P("@LpoComments", value.LpoComments), P("@User", User.Identity.Name)).FirstOrDefault();
            }
        }

        [ApiAuthorize("Requestor", "Master"), HttpDelete, Route("budget-lines/{budgetLineId:int}")]
        public IHttpActionResult DeleteBudgetLine(int budgetLineId)
        {
            return DeleteBudgetLineCore(budgetLineId);
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("budget-lines/{budgetLineId:int}/delete")]
        public IHttpActionResult DeleteBudgetLinePost(int budgetLineId)
        {
            return DeleteBudgetLineCore(budgetLineId);
        }

        private IHttpActionResult DeleteBudgetLineCore(int budgetLineId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try { DeleteBudgetLineRow(budgetLineId); return Ok(); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private void DeleteBudgetLineRow(int budgetLineId)
        {
            Db.Execute(@"
DECLARE @ProjectId int, @RequestorEmail nvarchar(254);
SELECT @ProjectId=p.ProjectId, @RequestorEmail=p.RequestorEmail
FROM dbo.BudgetLines bl
JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
WHERE bl.BudgetLineId=@BudgetLineId;
IF @ProjectId IS NULL BEGIN RAISERROR('Budget Line not found.',16,1); RETURN; END;
IF @IsElevated=0 AND UPPER(LTRIM(RTRIM(ISNULL(@RequestorEmail,''))))<>UPPER(LTRIM(RTRIM(ISNULL(@User,'')))) BEGIN RAISERROR('You are not allowed to delete this Budget Line.',16,1); RETURN; END;
IF EXISTS(SELECT 1 FROM dbo.Invoices WHERE BudgetLineId=@BudgetLineId) BEGIN RAISERROR('Budget Line cannot be deleted because it has Invoice(s). Delete the Invoice(s) first.',16,1); RETURN; END;
DELETE FROM dbo.Attachments WHERE EntityType IN ('BudgetLineCAM','BudgetLineLPO') AND EntityId=@BudgetLineId;
IF OBJECT_ID('dbo.BudgetLineSpendItems','U') IS NOT NULL DELETE FROM dbo.BudgetLineSpendItems WHERE BudgetLineId=@BudgetLineId;
DELETE FROM dbo.BudgetLines WHERE BudgetLineId=@BudgetLineId;",
                P("@BudgetLineId", budgetLineId),
                P("@User", User.Identity.Name),
                P("@IsElevated", User.IsInRole("Admin") || User.IsInRole("Master")));
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("invoices")]
        public IHttpActionResult SaveInvoice(InvoiceRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                if (value == null) throw new ArgumentException("Invoice details are required.");
                var project = value.ProjectId.HasValue
                    ? Db.Query("SELECT ProjectId,ProjectType,RequestorEmail,ContractBudget,Status ProjectStatus,CAST(NULL AS nvarchar(50)) BudgetLineStatus FROM dbo.Projects WHERE ProjectId=@ProjectId", P("@ProjectId", value.ProjectId)).FirstOrDefault()
                    : Db.Query(@"SELECT p.ProjectId,p.ProjectType,p.RequestorEmail,CAST(NULL AS decimal(19,2)) ContractBudget,p.Status ProjectStatus,bl.Status BudgetLineStatus
                        FROM dbo.BudgetLines bl JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
                        WHERE bl.BudgetLineId=@BudgetLineId", P("@BudgetLineId", value.BudgetLineId)).FirstOrDefault();
                if (project == null) throw new ArgumentException(value.ProjectId.HasValue ? "OPEX Contract was not found." : "Budget line was not found.");
                var isOpexContract = OpexContract.IsProjectType(Convert.ToString(project["ProjectType"]));
                if (isOpexContract)
                {
                    value.GlNumber = null;
                    value.InvoiceMemoNumber = (value.InvoiceMemoNumber ?? "").Trim();
                    if (value.InvoiceMemoNumber.Length > 100) throw new ArgumentException("Invoice Memo Number cannot exceed 100 characters.");
                }
                else value.InvoiceMemoNumber = null;
                var previousInvoice = value.InvoiceId.HasValue
                    ? Db.Query("SELECT * FROM dbo.Invoices WHERE InvoiceId=@InvoiceId", P("@InvoiceId", value.InvoiceId.Value)).FirstOrDefault()
                    : null;
                if (!value.InvoiceDate.HasValue) throw new ArgumentException("Invoice date is required.");
                value.Department = (value.Department ?? "").Trim();
                if (value.Department.Length > 200) throw new ArgumentException("Department cannot exceed 200 characters.");
                var status = (value.InvoiceStatus ?? "").Trim();
                var previousStatus = previousInvoice == null ? "" : Convert.ToString(previousInvoice["InvoiceStatus"]);
                if (value.SaveAsDraft && value.InvoiceId.HasValue && !string.Equals(previousStatus, "Draft", StringComparison.OrdinalIgnoreCase))
                    return BadRequest("Only a new or existing draft invoice can be saved as draft.");
                if (value.SaveAsDraft)
                {
                    if (string.IsNullOrWhiteSpace(value.InvoiceNumber)) return BadRequest("Invoice number is required to identify the draft.");
                    if (string.IsNullOrWhiteSpace(value.VendorName)) return BadRequest("Vendor is required to identify the draft.");
                    if (value.InvoiceAmount < 0) return BadRequest("Invoice amount cannot be negative.");
                    status = "Draft";
                }
                else if (string.Equals(status, "Draft", StringComparison.OrdinalIgnoreCase))
                    status = isOpexContract ? "In Progress" : "Raised";
                if (status == "Resubmitted" && !string.Equals(previousStatus, "Rejected", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Only a rejected invoice can be resubmitted.");
                if (string.Equals(previousStatus, "Rejected", StringComparison.OrdinalIgnoreCase) && status != "Rejected" && status != "Resubmitted") throw new ArgumentException("A rejected invoice must be resubmitted before it can move to another status.");
                if (isOpexContract)
                {
                    if (!value.ProjectId.HasValue || value.BudgetLineId.HasValue) throw new ArgumentException("OPEX Contract invoices must be linked directly to the contract.");
                    if (!User.IsInRole("Master") && !string.Equals(Convert.ToString(project["RequestorEmail"]), User.Identity.Name, StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("You are not allowed to add invoices to this OPEX Contract.");
                    if (string.Equals(Convert.ToString(project["ProjectStatus"]), "Draft", StringComparison.OrdinalIgnoreCase) && !value.SaveAsDraft) throw new ArgumentException("Complete the OPEX Contract before submitting an invoice.");
                    if (string.IsNullOrWhiteSpace(value.InvoiceNumber)) throw new ArgumentException("Invoice number is required.");
                    if (string.IsNullOrWhiteSpace(value.VendorName)) throw new ArgumentException("Vendor is required.");
                    if (!value.SaveAsDraft && value.InvoiceAmount <= 0) throw new ArgumentException("Invoice amount must be greater than zero.");
                    if (status != "Draft" && status != "In Progress" && status != "Rejected" && status != "Resubmitted" && status != "Paid") throw new ArgumentException("OPEX Contract invoice status must be Draft, In Progress, Rejected, Resubmitted, or Paid.");
                    if (status == "Paid" && !value.PaymentDate.HasValue) throw new ArgumentException("Payment date is required for a Paid invoice.");
                    if (!value.SaveAsDraft && status == "In Progress") value.PaymentDate = null;
                    if (!value.SaveAsDraft)
                    {
                        var total = Db.Query("SELECT ISNULL(SUM(InvoiceAmount),0) Total FROM dbo.Invoices WHERE ProjectId=@ProjectId AND InvoiceStatus NOT IN ('Rejected','Draft') AND (@InvoiceId IS NULL OR InvoiceId<>@InvoiceId)", P("@ProjectId", value.ProjectId), P("@InvoiceId", value.InvoiceId)).FirstOrDefault();
                        var contractBudget = project["ContractBudget"] == null || project["ContractBudget"] == DBNull.Value ? 0 : Convert.ToDecimal(project["ContractBudget"]);
                        if (Convert.ToDecimal(total["Total"]) + value.InvoiceAmount > contractBudget) throw new ArgumentException("Invoice total cannot exceed the OPEX Contract budget.");
                    }
                }
                else
                {
                    if (value.ProjectId.HasValue || !value.BudgetLineId.HasValue) throw new ArgumentException("Regular Project invoices must be linked to a Budget Line.");
                    if (string.Equals(Convert.ToString(project["BudgetLineStatus"]), "Draft", StringComparison.OrdinalIgnoreCase) && !value.SaveAsDraft) throw new ArgumentException("Complete the Budget Line before submitting an invoice.");
                    if (status != "Draft" && status != "Raised" && status != "Received" && status != "Outstanding" && status != "Rejected" && status != "Resubmitted" && status != "Settled" && status != "Paid") throw new ArgumentException("Select a valid invoice status.");
                    if (!value.SaveAsDraft) AmountValidation.ValidateInvoiceAmount(value.BudgetLineId.Value, value.InvoiceId, value.InvoiceAmount);
                    else if (value.InvoiceAmount < 0) throw new ArgumentException("Invoice amount cannot be negative.");
                }
                var saved = Db.Query("EXEC dbo.sp_SaveInvoice @Id,@Line,@Vendor,@Justification,@Gl,@Number,@Amount,@Status,@PaymentDate,@User,@Project,@InvoiceDate,@VendorSubmissionDate,@Department,@InvoiceMemoNumber", P("@Id", value.InvoiceId), P("@Line", value.BudgetLineId), P("@Vendor", value.VendorName), P("@Justification", value.Justification), P("@Gl", value.GlNumber), P("@Number", value.InvoiceNumber), P("@Amount", value.InvoiceAmount), P("@Status", status), P("@PaymentDate", value.PaymentDate), P("@User", User.Identity.Name), P("@Project", value.ProjectId), P("@InvoiceDate", value.InvoiceDate), P("@VendorSubmissionDate", value.VendorSubmissionDate), P("@Department", value.Department), P("@InvoiceMemoNumber", value.InvoiceMemoNumber)).FirstOrDefault();
                var invoiceId = value.InvoiceId ?? Convert.ToInt32(saved["InvoiceId"]);
                Db.Execute("UPDATE dbo.Invoices SET UpdatedBy=@User,UpdatedUtc=SYSUTCDATETIME() WHERE InvoiceId=@Id", P("@User", User.Identity.Name), P("@Id", invoiceId));
                var currentInvoice = Db.Query("SELECT * FROM dbo.Invoices WHERE InvoiceId=@InvoiceId", P("@InvoiceId", invoiceId)).FirstOrDefault();
                RecordAudit("Invoice", invoiceId, value.InvoiceId.HasValue ? "Update" : "Create", User.Identity.Name, value.InvoiceNumber, previousInvoice, currentInvoice);
                return Ok(saved);
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpDelete, Route("invoices/{invoiceId:int}")]
        public IHttpActionResult DeleteInvoice(int invoiceId)
        {
            return DeleteInvoiceCore(invoiceId);
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("invoices/{invoiceId:int}/delete")]
        public IHttpActionResult DeleteInvoicePost(int invoiceId)
        {
            return DeleteInvoiceCore(invoiceId);
        }

        private IHttpActionResult DeleteInvoiceCore(int invoiceId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try { DeleteInvoiceRow(invoiceId); return Ok(); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private void DeleteInvoiceRow(int invoiceId)
        {
            Db.Execute(@"
DECLARE @ProjectId int, @Status nvarchar(50), @RequestorEmail nvarchar(254);
SELECT @ProjectId=p.ProjectId, @Status=i.InvoiceStatus, @RequestorEmail=p.RequestorEmail
FROM dbo.Invoices i
LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId
LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
JOIN dbo.Projects p ON p.ProjectId=COALESCE(i.ProjectId,pet.ProjectId)
WHERE i.InvoiceId=@InvoiceId;
IF @ProjectId IS NULL BEGIN RAISERROR('Invoice not found.',16,1); RETURN; END;
IF UPPER(LTRIM(RTRIM(ISNULL(@Status,'')))) IN ('SETTLED','PAID') BEGIN RAISERROR('Settled or Paid invoices cannot be deleted.',16,1); RETURN; END;
IF @IsElevated=0 AND UPPER(LTRIM(RTRIM(ISNULL(@RequestorEmail,''))))<>UPPER(LTRIM(RTRIM(ISNULL(@User,'')))) BEGIN RAISERROR('You are not allowed to delete this Invoice.',16,1); RETURN; END;
DELETE FROM dbo.Attachments WHERE EntityType='InvoiceDocument' AND EntityId=@InvoiceId;
DELETE FROM dbo.Invoices WHERE InvoiceId=@InvoiceId;",
                P("@InvoiceId", invoiceId),
                P("@User", User.Identity.Name),
                P("@IsElevated", User.IsInRole("Admin") || User.IsInRole("Master")));
        }

        [ApiAuthorize("Admin", "Master"), HttpPut, Route("budgets/{budgetSourceId:int}")]
        public IHttpActionResult UpdateBudget(int budgetSourceId, BudgetSourceRequest value)
        {
            if (value == null) return BadRequest("Budget source details are required.");
            var description = (value.Description ?? "").Trim();
            if (description.Length == 0) return BadRequest("Description is required.");
            if (value.Budget < 0) return BadRequest("Budget must be zero or greater.");
            if (value.ActualUtilization.HasValue && value.ActualUtilization.Value < 0) return BadRequest("Actual Utilization must be zero or greater.");
            try
            {
                Db.Execute("EXEC dbo.sp_UpdateBudgetSource @Id=@Id,@Description=@Description,@Budget=@Budget,@User=@User,@ActualUtilization=@ActualUtilization,@LockedAmount=@LockedAmount,@NetBalance=@NetBalance",
                    P("@Id", budgetSourceId), P("@Description", description), P("@Budget", value.Budget), P("@User", User.Identity.Name), P("@ActualUtilization", value.ActualUtilization), P("@LockedAmount", value.LockedAmount), P("@NetBalance", value.NetBalance));
                return Ok();
            }
            catch (SqlException ex)
            {
                if (ex.Number == 50007) return NotFound();
                return BadRequest(ex.Message);
            }
        }

        [ApiAuthorize("Admin", "Master"), HttpDelete, Route("budgets/{budgetSourceId:int}")]
        public IHttpActionResult DeleteBudgetSource(int budgetSourceId)
        {
            try
            {
                Db.Execute(@"SET XACT_ABORT ON;
IF NOT EXISTS(SELECT 1 FROM dbo.Users u JOIN dbo.UserRoles ur ON ur.UserId=u.UserId JOIN dbo.Roles r ON r.RoleId=ur.RoleId WHERE u.Email=@User AND r.Name IN ('Admin','Master'))
 THROW 50006,'Only Admin or Master can delete CAPEX/OPEX sources.',1;
BEGIN TRAN;
DECLARE @ExternalId nvarchar(100),@BudgetType nvarchar(10);
SELECT @ExternalId=ExternalId,@BudgetType=BudgetType
FROM dbo.BudgetSources WITH(UPDLOCK,HOLDLOCK)
WHERE BudgetSourceId=@Id;
IF @ExternalId IS NULL THROW 50007,'Budget source was not found.',1;
IF EXISTS(SELECT 1 FROM dbo.Projects WHERE BudgetSourceId=@Id)
 OR (@BudgetType='OPEX' AND EXISTS(SELECT 1 FROM dbo.NonProjectOpexLines WHERE OpexReference=@ExternalId))
 THROW 50009,'This budget source is linked to project or OPEX records and cannot be deleted.',1;
INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail)
VALUES('BudgetSource',@Id,'Delete',@User);
DELETE FROM dbo.BudgetSources WHERE BudgetSourceId=@Id;
COMMIT;", P("@Id", budgetSourceId), P("@User", User.Identity.Name));
                return Ok();
            }
            catch (SqlException ex)
            {
                if (ex.Number == 50007) return NotFound();
                return BadRequest(ex.Message);
            }
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("budgets")]
        public IHttpActionResult CreateBudget(BudgetSourceCreateRequest value)
        {
            if (value == null) return BadRequest("Budget source details are required.");
            var budgetType = (value.BudgetType ?? "").Trim().ToUpperInvariant();
            var externalId = (value.ExternalId ?? "").Trim();
            var description = (value.Description ?? "").Trim();
            if (budgetType != "CAPEX" && budgetType != "OPEX") return BadRequest("Budget Type must be CAPEX or OPEX.");
            if (externalId.Length == 0) return BadRequest("ID is required.");
            if (description.Length == 0) return BadRequest("Description is required.");
            if (!value.Budget.HasValue) return BadRequest("Budget is required.");
            try
            {
                if (Db.Query("SELECT 1 Found FROM dbo.BudgetSources WHERE BudgetType=@Type AND UPPER(LTRIM(RTRIM(ExternalId)))=UPPER(@ExternalId)", P("@Type", budgetType), P("@ExternalId", externalId)).Count > 0)
                    return BadRequest(budgetType + " source " + externalId + " already exists. Edit it from the register or use Synchronize CSV.");
                // Same columns and validation as the CAPEX/OPEX CSV template.
                var rows = new List<List<string>>
                {
                    new List<string> { "Type", "ID", "Description", "Budget", "Actual Utilization", "Available Budget", "Locked Amt", "Budget after Locked Amt", "Claim Amt", "Net Balance" },
                    new List<string> { budgetType, externalId, description, SourceAmountText(value.Budget), SourceAmountText(value.ActualUtilization ?? value.Utilization), SourceAmountText(value.AvailableBudget),
                        SourceAmountText(value.LockedAmount), SourceAmountText(value.BudgetAfterLocked), SourceAmountText(value.ClaimAmount), SourceAmountText(value.NetBalance) }
                };
                CsvBulkImporter.ImportBudgetSources(rows, "Manual entry", User.Identity.Name);
                return Ok(Db.Query("SELECT BudgetSourceId,BudgetType,ExternalId FROM dbo.BudgetSources WHERE BudgetType=@Type AND ExternalId=@ExternalId", P("@Type", budgetType), P("@ExternalId", externalId)).FirstOrDefault());
            }
            catch (ArgumentException ex) { return BadRequest(ex.Message.Replace("Row 2 of Manual entry: ", "")); }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        private static string SourceAmountText(decimal? value)
        {
            return value.HasValue ? value.Value.ToString(CultureInfo.InvariantCulture) : "";
        }

        [ApiAuthorize("Admin", "Master"), HttpPost, Route("budgets/sync")]
        public async Task<IHttpActionResult> SyncBudgetSources()
        {
            try
            {
                if (!Request.Content.IsMimeMultipartContent()) return Content(HttpStatusCode.UnsupportedMediaType, "Use multipart/form-data.");
                var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
                var files = provider.Contents.Where(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName)).ToList();
                if (files.Count == 0) return BadRequest("Choose the CAPEX/OPEX CSV or Excel file first.");
                var imported = 0;
                foreach (var file in files)
                {
                    var fileName = Path.GetFileName(file.Headers.ContentDisposition.FileName.Trim('"'));
                    var extension = Path.GetExtension(fileName).ToLowerInvariant();
                    if (extension != ".csv" && extension != ".xlsx" && extension != ".xlsm") return BadRequest(fileName + " is not a CSV or Excel file.");
                    var rows = extension == ".csv"
                        ? CsvBulkImporter.Parse(await file.ReadAsStringAsync())
                        : SpreadsheetTableReader.Read(await file.ReadAsStreamAsync());
                    imported += CsvBulkImporter.ImportBudgetSources(rows, fileName, User.Identity.Name, true);
                }
                return Ok(new { imported = imported });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("attachments/{entityType}/{entityId:int}")]
        public async Task<IHttpActionResult> UploadAttachment(string entityType, int entityId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                if (entityType != null && entityType.Equals("InvoiceDocument", StringComparison.OrdinalIgnoreCase))
                {
                    var owner = Db.Query(@"SELECT i.ProjectId,p.RequestorEmail FROM dbo.Invoices i
                        LEFT JOIN dbo.BudgetLines bl ON bl.BudgetLineId=i.BudgetLineId
                        LEFT JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                        JOIN dbo.Projects p ON p.ProjectId=COALESCE(i.ProjectId,pet.ProjectId)
                        WHERE i.InvoiceId=@InvoiceId", P("@InvoiceId", entityId)).FirstOrDefault();
                    if (owner == null) return BadRequest("Invoice was not found.");
                    if (owner["ProjectId"] != null && owner["ProjectId"] != DBNull.Value && !User.IsInRole("Master") && !string.Equals(Convert.ToString(owner["RequestorEmail"]), User.Identity.Name, StringComparison.OrdinalIgnoreCase)) return Content(HttpStatusCode.Forbidden, "You are not allowed to upload documents to this invoice.");
                }
                if (!Request.Content.IsMimeMultipartContent()) return Content(HttpStatusCode.UnsupportedMediaType, "Use multipart/form-data.");
                var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
                var files = provider.Contents.Where(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName)).ToList();
                if (files.Count == 0) return BadRequest("Choose at least one supporting document first.");
                foreach (var file in files)
                {
                    var original = file.Headers.ContentDisposition == null ? null : file.Headers.ContentDisposition.FileName;
                    var originalName = AttachmentColumnValue(Path.GetFileName((original ?? "").Trim('"')), 260, "supporting-document");
                    var storedName = AttachmentColumnValue(StoredAttachmentName(originalName), 260, Guid.NewGuid().ToString("N"));
                    var contentType = AttachmentColumnValue(file.Headers.ContentType == null ? MimeMapping.GetMimeMapping(originalName) : file.Headers.ContentType.MediaType, 150, "application/octet-stream");
                    var bytes = await file.ReadAsByteArrayAsync();
                    WriteAttachmentFile(storedName, bytes);
                    SaveAttachmentRow(AttachmentColumnValue(AttachmentEntityType(entityType), 30, "PET"), entityId, originalName, storedName, contentType, bytes.LongLength, AttachmentColumnValue(User.Identity.Name, 254, "system"));
                }
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (IOException ex) { return BadRequest(ex.Message); }
            catch (UnauthorizedAccessException ex) { return BadRequest(ex.Message); }
            catch (HttpException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest("Unable to upload supporting document. " + ex.Message); }
        }

        private static string AttachmentEntityType(string entityType)
        {
            if (entityType != null && entityType.Equals("pet", StringComparison.OrdinalIgnoreCase)) return "PET";
            return entityType;
        }

        private static string PrimaryAttachmentRoot()
        {
            var configuredRoot = ConfigurationManager.AppSettings["AttachmentRoot"];
            if (!string.IsNullOrWhiteSpace(configuredRoot))
                return Path.IsPathRooted(configuredRoot) ? configuredRoot : HttpContext.Current.Server.MapPath(configuredRoot);
            return HttpContext.Current.Server.MapPath("~/App_Data/Attachments");
        }

        private static string FallbackAttachmentRoot()
        {
            return Path.Combine(Path.GetTempPath(), "DFM", "Attachments");
        }

        private static string EnsureAttachmentRoot(string root)
        {
            Directory.CreateDirectory(root);
            return root;
        }

        private static string StoredAttachmentName(string originalName)
        {
            var extension = Path.GetExtension(originalName ?? "");
            if (extension.Length > 20) extension = extension.Substring(0, 20);
            return Guid.NewGuid().ToString("N") + extension;
        }

        private static void WriteAttachmentFile(string storedName, byte[] bytes)
        {
            try { WriteAttachmentFileToRoot(PrimaryAttachmentRoot(), storedName, bytes); }
            catch (Exception ex)
            {
                if (!(ex is IOException) && !(ex is UnauthorizedAccessException) && !(ex is HttpException)) throw;
                WriteAttachmentFileToRoot(FallbackAttachmentRoot(), storedName, bytes);
            }
        }

        private static void WriteAttachmentFileToRoot(string root, string storedName, byte[] bytes)
        {
            var path = Path.Combine(EnsureAttachmentRoot(root), storedName);
            File.WriteAllBytes(path, bytes);
        }

        private static void SaveAttachmentRow(string entityType, int entityId, string originalName, string storedName, string contentType, long fileSize, string uploadedBy)
        {
            try
            {
                Db.Execute("EXEC dbo.sp_InsertAttachment @type,@id,@original,@stored,@content,@size,@user", P("@type", entityType), P("@id", entityId), P("@original", originalName), P("@stored", storedName), P("@content", contentType), P("@size", fileSize), P("@user", uploadedBy));
            }
            catch (SqlException)
            {
                Db.Execute(@"INSERT dbo.Attachments(EntityType,EntityId,OriginalName,StoredName,ContentType,FileSize,UploadedBy)
                    VALUES(@type,@id,@original,@stored,@content,@size,@user)", P("@type", entityType), P("@id", entityId), P("@original", originalName), P("@stored", storedName), P("@content", contentType), P("@size", fileSize), P("@user", uploadedBy));
            }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("non-project-opex")]
        public IHttpActionResult CreateNonProjectOpex(NonProjectOpexRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                var row = NonProjectOpexRequestRow(value);
                var sourceError = NonProjectOpexSourceError(row);
                if (sourceError != null) return BadRequest(sourceError);
                var batch = Db.Query("INSERT dbo.NonProjectOpexBatches(SourceFile,CreatedBy) VALUES('Manual entry',@user); SELECT CONVERT(int,SCOPE_IDENTITY()) NonProjectOpexBatchId", P("@user", User.Identity.Name)).FirstOrDefault();
                var batchId = Convert.ToInt32(batch["NonProjectOpexBatchId"]);
                SaveNonProjectOpexRow(batchId, row, User.Identity.Name);
                return Ok(new { imported = 1, batchId = batchId });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("non-project-opex/{lineId:int}")]
        public IHttpActionResult UpdateNonProjectOpex(int lineId, NonProjectOpexRequest value)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                var existing = EditableNonProjectOpexLine(lineId);
                if (existing == null) return NotFound();
                var row = NonProjectOpexRequestRow(value);
                var sourceError = NonProjectOpexSourceError(row);
                if (sourceError != null) return BadRequest(sourceError);
                Db.Execute(@"UPDATE dbo.NonProjectOpexLines SET Initiative=@Initiative,Platform=@Platform,LineItem=@LineItem,EpmId=@EpmId,OpexReference=@OpexReference,GlNumber=@GlNumber,
                    BudgetApprovedAed=@BudgetApprovedAed,MemoCamId=@MemoCamId,AmountApprovedAed=@AmountApprovedAed,Vendor=@Vendor,DateRaised=@DateRaised,LpoSoNumber=@LpoSoNumber,PoDate=@PoDate,
                    AmsNumber=@AmsNumber,CamStatus=@CamStatus,Description=@Description,InvoiceMemoNumber=@InvoiceMemoNumber,InvoiceNumber=@InvoiceNumber,InvoiceAmountAed=@InvoiceAmountAed,
                    InvoiceDate=@InvoiceDate,InvoiceEntryProcessDate=@InvoiceEntryProcessDate,InvoiceStatus=@InvoiceStatus,InvoiceDescription=@InvoiceDescription,Folder=@Folder,HandledBy=@HandledBy,Column1=@Column1
                    WHERE NonProjectOpexLineId=@Id",
                    P("@Id", lineId), P("@Initiative", row["Initiative"]), P("@Platform", row["Platform"]), P("@LineItem", row["LineItem"]), P("@EpmId", row["EpmId"]),
                    P("@OpexReference", row["OpexReference"]), P("@GlNumber", row["GlNumber"]), P("@BudgetApprovedAed", row["BudgetApprovedAed"]), P("@MemoCamId", row["MemoCamId"]),
                    P("@AmountApprovedAed", row["AmountApprovedAed"]), P("@Vendor", row["Vendor"]), P("@DateRaised", row["DateRaised"]), P("@LpoSoNumber", row["LpoSoNumber"]), P("@PoDate", row["PoDate"]),
                    P("@AmsNumber", row["AmsNumber"]), P("@CamStatus", row["CamStatus"]), P("@Description", row["Description"]), P("@InvoiceMemoNumber", row["InvoiceMemoNumber"]), P("@InvoiceNumber", row["InvoiceNumber"]),
                    P("@InvoiceAmountAed", row["InvoiceAmountAed"]), P("@InvoiceDate", row["InvoiceDate"]), P("@InvoiceEntryProcessDate", row["InvoiceEntryProcessDate"]), P("@InvoiceStatus", row["InvoiceStatus"]),
                    P("@InvoiceDescription", row["InvoiceDescription"]), P("@Folder", row["Folder"]), P("@HandledBy", row["HandledBy"]), P("@Column1", row["Column1"]));
                return Ok(new { batchId = Convert.ToInt32(existing["NonProjectOpexBatchId"]) });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("non-project-opex/{lineId:int}/delete")]
        public IHttpActionResult DeleteNonProjectOpex(int lineId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                if (EditableNonProjectOpexLine(lineId) == null) return NotFound();
                Db.Execute(@"DECLARE @batch int=(SELECT NonProjectOpexBatchId FROM dbo.NonProjectOpexLines WHERE NonProjectOpexLineId=@Id);
                    DELETE dbo.NonProjectOpexLines WHERE NonProjectOpexLineId=@Id;
                    IF NOT EXISTS(SELECT 1 FROM dbo.NonProjectOpexLines WHERE NonProjectOpexBatchId=@batch)
                    BEGIN
                        DELETE dbo.Attachments WHERE EntityType='NonProjectOpexBatch' AND EntityId=@batch;
                        DELETE dbo.NonProjectOpexBatches WHERE NonProjectOpexBatchId=@batch;
                    END", P("@Id", lineId));
                return Ok();
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
        }

        // Master/Admin can change any record; others only their own.
        private Dictionary<string, object> EditableNonProjectOpexLine(int lineId)
        {
            return Db.Query(@"SELECT NonProjectOpexLineId,NonProjectOpexBatchId FROM dbo.NonProjectOpexLines
                WHERE NonProjectOpexLineId=@Id AND (@isMaster=1 OR LOWER(LTRIM(RTRIM(CreatedBy)))=LOWER(LTRIM(RTRIM(@user))))",
                P("@Id", lineId), P("@isMaster", User.IsInRole("Master") || User.IsInRole("Admin")), P("@user", User.Identity.Name)).FirstOrDefault();
        }

        private static string NonProjectOpexSourceError(Dictionary<string, object> row)
        {
            var opexReference = row["OpexReference"] as string;
            if (string.IsNullOrEmpty(opexReference)) return "Select the OPEX source from CAPEX / OPEX.";
            return Db.Query("SELECT 1 Found FROM dbo.BudgetSources WHERE BudgetType='OPEX' AND ExternalId=@id", P("@id", opexReference)).Any()
                ? null : "The selected OPEX source does not exist in CAPEX / OPEX.";
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("non-project-opex/import")]
        public async Task<IHttpActionResult> ImportNonProjectOpex()
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                if (!Request.Content.IsMimeMultipartContent()) return Content(HttpStatusCode.UnsupportedMediaType, "Use multipart/form-data.");
                var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
                var files = provider.Contents.Where(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName)).ToList();
                var dataFile = files.FirstOrDefault(file => MultipartFieldName(file).Equals("dataFile", StringComparison.OrdinalIgnoreCase));
                var supportingFile = files.FirstOrDefault(file => MultipartFieldName(file).Equals("supportingFile", StringComparison.OrdinalIgnoreCase));
                if (dataFile == null) return BadRequest("Choose the legacy OPEX Contract CSV or Excel file first.");

                var sourceFileName = Path.GetFileName(dataFile.Headers.ContentDisposition.FileName.Trim('"'));
                var extension = Path.GetExtension(sourceFileName).ToLowerInvariant();
                if (extension != ".csv" && extension != ".xlsx" && extension != ".xlsm") return BadRequest("The data file must be CSV, XLSX, or XLSM.");
                var sourceBytes = await dataFile.ReadAsByteArrayAsync();
                if (sourceBytes.LongLength > 50L * 1024 * 1024) return BadRequest("The data file exceeds the 50 MB upload limit.");
                var rows = extension == ".csv"
                    ? CsvBulkImporter.Parse(System.Text.Encoding.UTF8.GetString(sourceBytes))
                    : SpreadsheetTableReader.Read(new MemoryStream(sourceBytes));
                var importRows = ParseNonProjectOpexRows(rows, sourceFileName);
                if (importRows.Count == 0) return BadRequest("The upload has no legacy OPEX Contract data rows.");

                var batch = Db.Query("INSERT dbo.NonProjectOpexBatches(SourceFile,CreatedBy) VALUES(@source,@user); SELECT CONVERT(int,SCOPE_IDENTITY()) NonProjectOpexBatchId", P("@source", AttachmentColumnValue(sourceFileName, 260, "upload.csv")), P("@user", User.Identity.Name)).FirstOrDefault();
                var batchId = Convert.ToInt32(batch["NonProjectOpexBatchId"]);
                if (supportingFile != null)
                {
                    var supportingOriginalName = AttachmentColumnValue(Path.GetFileName(supportingFile.Headers.ContentDisposition.FileName.Trim('"')), 260, "supporting-document");
                    var supportingBytes = await supportingFile.ReadAsByteArrayAsync();
                    if (supportingBytes.Length == 0) return BadRequest("The supporting document is empty.");
                    if (supportingBytes.LongLength > 50L * 1024 * 1024) return BadRequest("The supporting document exceeds the 50 MB upload limit.");
                    var storedName = AttachmentColumnValue(StoredAttachmentName(supportingOriginalName), 260, Guid.NewGuid().ToString("N"));
                    var contentType = AttachmentColumnValue(supportingFile.Headers.ContentType == null ? MimeMapping.GetMimeMapping(supportingOriginalName) : supportingFile.Headers.ContentType.MediaType, 150, "application/octet-stream");
                    WriteAttachmentFile(storedName, supportingBytes);
                    SaveAttachmentRow("NonProjectOpexBatch", batchId, supportingOriginalName, storedName, contentType, supportingBytes.LongLength, User.Identity.Name);
                }
                foreach (var row in importRows) SaveNonProjectOpexRow(batchId, row, User.Identity.Name);
                return Ok(new { imported = importRows.Count, batchId = batchId });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (ArgumentException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest("Unable to import legacy OPEX Contract rows. " + ex.Message); }
        }

        private static Dictionary<string, object> NonProjectOpexRequestRow(NonProjectOpexRequest value)
        {
            if (value == null) throw new ArgumentException("Legacy OPEX Contract details are required.");
            value.Initiative = RequiredImportText(value.Initiative, "Initiative", 500);
            value.LineItem = RequiredImportText(value.LineItem, "Line Item", 200);
            value.BudgetType = RequiredImportText(value.BudgetType, "Budget Type", 10);
            if (!value.BudgetType.Equals("OPEX", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Budget Type must be OPEX. OPEX Contract records are OPEX only.");
            value.Vendor = RequiredImportText(value.Vendor, "Vendor", 300);
            if (value.AmountApprovedAed <= 0) throw new ArgumentException("Amount Apprd(AED) must be greater than zero.");
            return new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase)
            {
                { "Initiative", value.Initiative }, { "Platform", OptionalImportText(value.Platform, "Platform", 200) }, { "LineItem", value.LineItem },
                { "EpmId", OptionalImportText(value.EpmId, "EPM ID", 100) }, { "BudgetType", "OPEX" }, { "OpexReference", OptionalImportText(value.OpexReference, "Capex ID/OPEX", 100) },
                { "GlNumber", OptionalImportText(value.GlNumber, "GL #", 50) }, { "BudgetApprovedAed", value.BudgetApprovedAed }, { "MemoCamId", OptionalImportText(value.MemoCamId, "Memo/CAM ID", 100) },
                { "AmountApprovedAed", value.AmountApprovedAed }, { "Vendor", value.Vendor }, { "DateRaised", value.DateRaised }, { "LpoSoNumber", OptionalImportText(value.LpoSoNumber, "LPO/SO #", 100) },
                { "PoDate", value.PoDate }, { "AmsNumber", OptionalImportText(value.AmsNumber, "AMS #", 100) }, { "CamStatus", OptionalImportText(value.CamStatus, "CAM Status", 100) },
                { "Description", OptionalImportText(value.Description, "Description", 1000) }, { "InvoiceMemoNumber", OptionalImportText(value.InvoiceMemoNumber, "Invoice Memo#", 100) },
                { "InvoiceNumber", OptionalImportText(value.InvoiceNumber, "Invoice #", 100) }, { "InvoiceAmountAed", value.InvoiceAmountAed }, { "InvoiceDate", value.InvoiceDate },
                { "InvoiceEntryProcessDate", value.InvoiceEntryProcessDate }, { "InvoiceStatus", OptionalImportText(value.InvoiceStatus, "Invoice Status", 100) },
                { "InvoiceDescription", OptionalImportText(value.InvoiceDescription, "Invoice Desc.", 1000) }, { "Folder", OptionalImportText(value.Folder, "Folder", 500) },
                { "HandledBy", OptionalImportText(value.HandledBy, "Handled By", 254) }, { "Column1", OptionalImportText(value.Column1, "Column1", 500) }
            };
        }

        private static string RequiredImportText(string value, string header, int maxLength)
        {
            var text = (value ?? "").Trim();
            if (text.Length == 0) throw new ArgumentException(header + " is required.");
            if (text.Length > maxLength) throw new ArgumentException(header + " exceeds " + maxLength + " characters.");
            return text;
        }

        private static string OptionalImportText(string value, string header, int maxLength)
        {
            var text = (value ?? "").Trim();
            if (text.Length > maxLength) throw new ArgumentException(header + " exceeds " + maxLength + " characters.");
            return text.Length == 0 ? null : text;
        }

        private static string MultipartFieldName(HttpContent content)
        {
            var name = content.Headers.ContentDisposition == null ? "" : content.Headers.ContentDisposition.Name;
            return (name ?? "").Trim('"');
        }

        private static readonly string[] NonProjectOpexHeaders = {
            "Initiative", "Platform", "Line Item", "EPM ID", "Budget Type", "Capex ID/OPEX", "GL #", "Budget Apprd(AED)",
            "Memo/CAM ID", "Amount Apprd(AED)", "Vendor", "DATE RAISED", "LPO/SO #", "PO Date", "AMS #", "CAM Status",
            "Description", "Invoice Memo#", "Invoice #", "Invoice Amount(AED)", "Invoice Date", "Invoice Entry/Process Date",
            "Invoice Status", "Invoice Desc.", "Folder", "Handled By", "Column1"
        };

        private static List<Dictionary<string, object>> ParseNonProjectOpexRows(List<List<string>> rows, string sourceName)
        {
            var headerRow = -1;
            var headerMap = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            for (var rowIndex = 0; rowIndex < rows.Count; rowIndex++)
            {
                var candidate = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                for (var column = 0; column < rows[rowIndex].Count; column++)
                {
                    var key = NormalizeImportHeader(rows[rowIndex][column]);
                    if (!string.IsNullOrEmpty(key) && !candidate.ContainsKey(key)) candidate.Add(key, column);
                }
                if (NonProjectOpexHeaders.All(header => candidate.ContainsKey(NormalizeImportHeader(header))))
                {
                    headerRow = rowIndex;
                    headerMap = candidate;
                    break;
                }
            }
            if (headerRow < 0) throw new ArgumentException("The " + sourceName + " must contain all columns from the legacy OPEX Contract template.");

            var result = new List<Dictionary<string, object>>();
            for (var rowIndex = headerRow + 1; rowIndex < rows.Count; rowIndex++)
            {
                var cells = rows[rowIndex];
                if (cells.All(string.IsNullOrWhiteSpace)) continue;
                var rowNumber = rowIndex + 1;
                var initiative = ImportText(cells, headerMap, "Initiative", 500, true, rowNumber);
                var lineItem = ImportText(cells, headerMap, "Line Item", 200, true, rowNumber);
                var budgetType = ImportText(cells, headerMap, "Budget Type", 10, true, rowNumber);
                if (!budgetType.Equals("OPEX", StringComparison.OrdinalIgnoreCase) && !budgetType.Equals("Opex", StringComparison.OrdinalIgnoreCase))
                    throw new ArgumentException("Row " + rowNumber + ": Budget Type must be Opex. OPEX Contract records are OPEX only.");
                var amountApproved = ImportDecimal(cells, headerMap, "Amount Apprd(AED)", false, rowNumber);
                if (amountApproved.Value <= 0) throw new ArgumentException("Row " + rowNumber + ": Amount Apprd(AED) must be greater than zero.");
                var vendor = ImportText(cells, headerMap, "Vendor", 300, true, rowNumber);
                var record = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase)
                {
                    { "Initiative", initiative }, { "Platform", ImportText(cells, headerMap, "Platform", 200, false, rowNumber) },
                    { "LineItem", lineItem }, { "EpmId", ImportText(cells, headerMap, "EPM ID", 100, false, rowNumber) },
                    { "BudgetType", "OPEX" }, { "OpexReference", ImportText(cells, headerMap, "Capex ID/OPEX", 100, false, rowNumber) },
                    { "GlNumber", ImportText(cells, headerMap, "GL #", 50, false, rowNumber) },
                    { "BudgetApprovedAed", ImportDecimal(cells, headerMap, "Budget Apprd(AED)", true, rowNumber) },
                    { "MemoCamId", ImportText(cells, headerMap, "Memo/CAM ID", 100, false, rowNumber) },
                    { "AmountApprovedAed", amountApproved.Value }, { "Vendor", vendor },
                    { "DateRaised", ImportDate(cells, headerMap, "DATE RAISED", rowNumber) },
                    { "LpoSoNumber", ImportText(cells, headerMap, "LPO/SO #", 100, false, rowNumber) },
                    { "PoDate", ImportDate(cells, headerMap, "PO Date", rowNumber) },
                    { "AmsNumber", ImportText(cells, headerMap, "AMS #", 100, false, rowNumber) },
                    { "CamStatus", ImportText(cells, headerMap, "CAM Status", 100, false, rowNumber) },
                    { "Description", ImportText(cells, headerMap, "Description", 1000, false, rowNumber) },
                    { "InvoiceMemoNumber", ImportText(cells, headerMap, "Invoice Memo#", 100, false, rowNumber) },
                    { "InvoiceNumber", ImportText(cells, headerMap, "Invoice #", 100, false, rowNumber) },
                    { "InvoiceAmountAed", ImportDecimal(cells, headerMap, "Invoice Amount(AED)", true, rowNumber) },
                    { "InvoiceDate", ImportDate(cells, headerMap, "Invoice Date", rowNumber) },
                    { "InvoiceEntryProcessDate", ImportDate(cells, headerMap, "Invoice Entry/Process Date", rowNumber) },
                    { "InvoiceStatus", ImportText(cells, headerMap, "Invoice Status", 100, false, rowNumber) },
                    { "InvoiceDescription", ImportText(cells, headerMap, "Invoice Desc.", 1000, false, rowNumber) },
                    { "Folder", ImportText(cells, headerMap, "Folder", 500, false, rowNumber) },
                    { "HandledBy", ImportText(cells, headerMap, "Handled By", 254, false, rowNumber) },
                    { "Column1", ImportText(cells, headerMap, "Column1", 500, false, rowNumber) }
                };
                result.Add(record);
            }
            return result;
        }

        private static string NormalizeImportHeader(string value)
        {
            return new string((value ?? "").ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
        }

        private static string ImportText(List<string> cells, Dictionary<string, int> headers, string header, int maxLength, bool required, int rowNumber)
        {
            var index = headers[NormalizeImportHeader(header)];
            var value = index < cells.Count ? (cells[index] ?? "").Trim() : "";
            if (required && value.Length == 0) throw new ArgumentException("Row " + rowNumber + ": " + header + " is required.");
            if (value.Length > maxLength) throw new ArgumentException("Row " + rowNumber + ": " + header + " exceeds " + maxLength + " characters.");
            return value.Length == 0 ? null : value;
        }

        private static decimal? ImportDecimal(List<string> cells, Dictionary<string, int> headers, string header, bool optional, int rowNumber)
        {
            var index = headers[NormalizeImportHeader(header)];
            var text = index < cells.Count ? (cells[index] ?? "").Trim() : "";
            if (text.Length == 0 && optional) return null;
            decimal value;
            var cleaned = text.Replace(",", "").Replace("AED", "").Trim();
            if (!decimal.TryParse(cleaned, NumberStyles.Number | NumberStyles.AllowCurrencySymbol | NumberStyles.AllowParentheses, CultureInfo.InvariantCulture, out value))
                throw new ArgumentException("Row " + rowNumber + ": " + header + " must be a valid amount.");
            return value;
        }

        private static DateTime? ImportDate(List<string> cells, Dictionary<string, int> headers, string header, int rowNumber)
        {
            var index = headers[NormalizeImportHeader(header)];
            var text = index < cells.Count ? (cells[index] ?? "").Trim() : "";
            if (text.Length == 0) return null;
            DateTime value;
            if (DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out value)) return value.Date;
            var formats = new[] { "MMM-yy", "MMM-yyyy", "MMMM-yy", "MMMM-yyyy", "d-MMM-yy", "d-MMM-yyyy", "dd-MMM-yy", "dd-MMM-yyyy" };
            if (DateTime.TryParseExact(text, formats, CultureInfo.InvariantCulture, DateTimeStyles.None, out value)) return value.Date;
            double serial;
            if (double.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out serial) && serial > 0)
            {
                try { return DateTime.FromOADate(serial).Date; }
                catch (ArgumentException) { }
            }
            throw new ArgumentException("Row " + rowNumber + ": " + header + " must be a valid date.");
        }

        private static void SaveNonProjectOpexRow(int batchId, Dictionary<string, object> row, string userEmail)
        {
            Db.Execute(@"INSERT dbo.NonProjectOpexLines(NonProjectOpexBatchId,Initiative,Platform,LineItem,EpmId,BudgetType,OpexReference,GlNumber,BudgetApprovedAed,MemoCamId,AmountApprovedAed,Vendor,DateRaised,LpoSoNumber,PoDate,AmsNumber,CamStatus,Description,InvoiceMemoNumber,InvoiceNumber,InvoiceAmountAed,InvoiceDate,InvoiceEntryProcessDate,InvoiceStatus,InvoiceDescription,Folder,HandledBy,Column1,CreatedBy)
                VALUES(@Batch,@Initiative,@Platform,@LineItem,@EpmId,@BudgetType,@OpexReference,@GlNumber,@BudgetApprovedAed,@MemoCamId,@AmountApprovedAed,@Vendor,@DateRaised,@LpoSoNumber,@PoDate,@AmsNumber,@CamStatus,@Description,@InvoiceMemoNumber,@InvoiceNumber,@InvoiceAmountAed,@InvoiceDate,@InvoiceEntryProcessDate,@InvoiceStatus,@InvoiceDescription,@Folder,@HandledBy,@Column1,@User)",
                P("@Batch", batchId), P("@Initiative", row["Initiative"]), P("@Platform", row["Platform"]), P("@LineItem", row["LineItem"]), P("@EpmId", row["EpmId"]),
                P("@BudgetType", row["BudgetType"]), P("@OpexReference", row["OpexReference"]), P("@GlNumber", row["GlNumber"]), P("@BudgetApprovedAed", row["BudgetApprovedAed"]), P("@MemoCamId", row["MemoCamId"]),
                P("@AmountApprovedAed", row["AmountApprovedAed"]), P("@Vendor", row["Vendor"]), P("@DateRaised", row["DateRaised"]), P("@LpoSoNumber", row["LpoSoNumber"]), P("@PoDate", row["PoDate"]),
                P("@AmsNumber", row["AmsNumber"]), P("@CamStatus", row["CamStatus"]), P("@Description", row["Description"]), P("@InvoiceMemoNumber", row["InvoiceMemoNumber"]), P("@InvoiceNumber", row["InvoiceNumber"]),
                P("@InvoiceAmountAed", row["InvoiceAmountAed"]), P("@InvoiceDate", row["InvoiceDate"]), P("@InvoiceEntryProcessDate", row["InvoiceEntryProcessDate"]), P("@InvoiceStatus", row["InvoiceStatus"]), P("@InvoiceDescription", row["InvoiceDescription"]),
                P("@Folder", row["Folder"]), P("@HandledBy", row["HandledBy"]), P("@Column1", row["Column1"]), P("@User", userEmail));
        }

        private static string AttachmentColumnValue(string value, int maxLength, string fallback)
        {
            var text = string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
            return text.Length <= maxLength ? text : text.Substring(0, maxLength);
        }

        [HttpGet, Route("attachments/{attachmentId:long}")]
        public IHttpActionResult DownloadAttachment(long attachmentId, bool inline = false)
        {
            var row = Db.Query("SELECT OriginalName,StoredName,ContentType FROM dbo.Attachments WHERE AttachmentId=@AttachmentId", P("@AttachmentId", attachmentId)).FirstOrDefault();
            if (row == null) return NotFound();
            var path = AttachmentPath(Convert.ToString(row["StoredName"]));
            if (!File.Exists(path)) return NotFound();
            var originalName = Convert.ToString(row["OriginalName"]);
            var response = Request.CreateResponse(HttpStatusCode.OK);
            response.Content = new StreamContent(File.OpenRead(path));
            response.Content.Headers.ContentType = new MediaTypeHeaderValue(AttachmentContentType(row["ContentType"], originalName));
            response.Content.Headers.ContentDisposition = new ContentDispositionHeaderValue(inline ? "inline" : "attachment") { FileName = originalName };
            return ResponseMessage(response);
        }

        private static string AttachmentPath(string storedName)
        {
            var roots = new[] { PrimaryAttachmentRoot(), FallbackAttachmentRoot() };
            foreach (var root in roots)
            {
                var path = Path.Combine(root, storedName);
                if (File.Exists(path)) return path;
            }
            return Path.Combine(roots[0], storedName);
        }

        private static string AttachmentContentType(object storedContentType, string originalName)
        {
            var contentType = Convert.ToString(storedContentType);
            if (!string.IsNullOrWhiteSpace(contentType) && !contentType.Equals("application/octet-stream", StringComparison.OrdinalIgnoreCase)) return contentType;
            return MimeMapping.GetMimeMapping(originalName ?? "attachment");
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("bulk/pet/{projectId:int}/preview")]
        public async Task<IHttpActionResult> PreviewPetBulk(int projectId)
        {
            try
            {
                return Ok(new { rows = await ReadPetPreviewRows() });
            }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("bulk/pet/{projectId:int}/rows")]
        public IHttpActionResult BulkPetRows(int projectId, List<PetUploadRowRequest> rows)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            try
            {
                var imported = CsvBulkImporter.ImportPetRows(projectId, rows, User.Identity.Name);
                return Ok(new { imported = imported });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        [ApiAuthorize("Requestor", "Master"), HttpPost, Route("bulk/{kind}/{parentId:int}")]
        public async Task<IHttpActionResult> Bulk(string kind, int parentId)
        {
            if (IsApproverOnly()) return RejectApproverWrite();
            if (!new[] { "pet", "budget", "invoice", "contractInvoice" }.Contains(kind, StringComparer.OrdinalIgnoreCase)) return BadRequest("Unknown template type.");
            try
            {
                int imported;
                if (Request.Content.IsMimeMultipartContent())
                {
                    var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
                    var file = provider.Contents.FirstOrDefault(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName));
                    if (file == null) return BadRequest("Choose a file to import.");
                    var fileName = file.Headers.ContentDisposition.FileName.Trim('"');
                    var extension = Path.GetExtension(fileName).ToLowerInvariant();
                    if (extension == ".xlsx" || extension == ".xlsm")
                    {
                        var rows = SpreadsheetTableReader.Read(await file.ReadAsStreamAsync());
                        imported = CsvBulkImporter.ImportRows(kind, parentId, rows, User.Identity.Name, "Excel workbook");
                    }
                    else
                    {
                        imported = CsvBulkImporter.Import(kind, parentId, await file.ReadAsStringAsync(), User.Identity.Name);
                    }
                }
                else
                {
                    var csv = await Request.Content.ReadAsStringAsync();
                    imported = CsvBulkImporter.Import(kind, parentId, csv, User.Identity.Name);
                }
                return Ok(new { imported = imported });
            }
            catch (SqlException ex) { return BadRequest(ex.Message); }
            catch (Exception ex) { return BadRequest(ex.Message); }
        }

        private async Task<List<List<string>>> ReadImportRows()
        {
            if (!Request.Content.IsMimeMultipartContent()) return CsvBulkImporter.Parse(await Request.Content.ReadAsStringAsync());
            var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
            var file = provider.Contents.FirstOrDefault(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName));
            if (file == null) throw new ArgumentException("Choose a file to import.");
            var fileName = file.Headers.ContentDisposition.FileName.Trim('"');
            var extension = Path.GetExtension(fileName).ToLowerInvariant();
            if (extension == ".xlsx" || extension == ".xlsm") return SpreadsheetTableReader.Read(await file.ReadAsStreamAsync());
            return CsvBulkImporter.Parse(await file.ReadAsStringAsync());
        }

        private async Task<List<PetUploadRowRequest>> ReadPetPreviewRows()
        {
            if (!Request.Content.IsMimeMultipartContent()) return CsvBulkImporter.PreviewPetRows(CsvBulkImporter.Parse(await Request.Content.ReadAsStringAsync()), "uploaded file");
            var provider = await Request.Content.ReadAsMultipartAsync(new MultipartMemoryStreamProvider());
            var file = provider.Contents.FirstOrDefault(content => content.Headers.ContentDisposition != null && !string.IsNullOrWhiteSpace(content.Headers.ContentDisposition.FileName));
            if (file == null) throw new ArgumentException("Choose a file to import.");
            var fileName = file.Headers.ContentDisposition.FileName.Trim('"');
            var extension = Path.GetExtension(fileName).ToLowerInvariant();
            if (extension != ".xlsx" && extension != ".xlsm") return CsvBulkImporter.PreviewPetRows(CsvBulkImporter.Parse(await file.ReadAsStringAsync()), fileName);
            Exception lastError = null;
            foreach (var worksheetRows in SpreadsheetTableReader.ReadWorksheets(await file.ReadAsStreamAsync()))
            {
                try { return CsvBulkImporter.PreviewPetRows(worksheetRows, fileName); }
                catch (Exception ex) { lastError = ex; }
            }
            throw lastError ?? new ArgumentException("The Excel workbook does not contain PET template rows.");
        }

        private static bool ValidAdminPassword(string value) { return !string.IsNullOrEmpty(value) && value.Length >= 10 && value.Any(char.IsUpper) && value.Any(char.IsLower) && value.Any(char.IsDigit) && value.Any(ch => !char.IsLetterOrDigit(ch)); }
        private static SqlParameter PBinary(string name, byte[] value) { return new SqlParameter(name, System.Data.SqlDbType.VarBinary, 64) { Value = value == null ? (object)DBNull.Value : value }; }
        private static SqlParameter P(string name, object value) { return new SqlParameter(name, Db.Value(value)); }

        private static void ValidatePetRequiredDropdowns(SpendItemRequest value)
        {
            if (value == null) throw new ArgumentException("PET line item details are required.");
            var department = NormalizeDepartment(value.Department);
            if (department == null) throw new ArgumentException("Department is required.");
            var unitType = MatchOption(value.UnitType, UnitTypeOptions);
            if (unitType == null) throw new ArgumentException("Unit Type is required.");
            var costType = MatchOption(value.CostType, CostTypeOptions);
            if (costType == null) throw new ArgumentException("Cost Type is required.");
            if (value.YearlyRecurrence.HasValue && (value.YearlyRecurrence.Value < 1 || value.YearlyRecurrence.Value > 5)) value.YearlyRecurrence = null;
            value.Department = department;
            value.UnitType = unitType;
            value.CostType = costType;
        }

        private static string NormalizeDepartment(string value)
        {
            var department = MatchOption(value, DepartmentOptions);
            var trimmed = (value ?? "").Trim();
            return department ?? (string.IsNullOrWhiteSpace(trimmed) ? null : trimmed);
        }

        private static string MatchOption(string value, IEnumerable<string> options)
        {
            var key = OptionKey(value);
            return options.FirstOrDefault(option => OptionKey(option) == key);
        }

        private static string OptionKey(string value)
        {
            var key = new string((value ?? "").Trim().ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
            return key == "eal" ? "eai" : key;
        }

        private static string NormalizeEditableVendor(string vendor)
        {
            var selected = (vendor ?? "").Trim();
            if (selected.Length == 0) throw new ArgumentException("Vendor Name is required.");
            return selected;
        }

        private static List<int> BudgetLineSourceSpendItemIds(BudgetLineRequest value)
        {
            var ids = (value.SourceSpendItemIds ?? new List<int>()).Where(id => id > 0).Distinct().ToList();
            if (ids.Count > 1) throw new ArgumentException("Select only one PET line for this Budget Line.");
            return ids;
        }

        private static void ValidateBudgetLineSourceSpendItems(int petId, List<int> sourceSpendItemIds)
        {
            var parameters = new List<SqlParameter> { P("@PetId", petId) };
            var names = sourceSpendItemIds.Select((id, index) => "@SpendItem" + index).ToArray();
            for (var index = 0; index < sourceSpendItemIds.Count; index++) parameters.Add(P(names[index], sourceSpendItemIds[index]));
            var row = Db.Query("SELECT COUNT(1) SelectedCount FROM dbo.SpendItems WHERE PetId=@PetId AND SpendItemId IN (" + string.Join(",", names) + ")", parameters.ToArray()).FirstOrDefault();
            if (row == null || Convert.ToInt32(row["SelectedCount"]) != sourceSpendItemIds.Count) throw new ArgumentException("Selected PET line must belong to the selected PET Request.");
        }

        private static void ValidateBudgetLineVendorSelection(int petId, List<int> sourceSpendItemIds, string vendor)
        {
            if (sourceSpendItemIds == null || sourceSpendItemIds.Count == 0) return;
            var row = Db.Query("SELECT Vendor FROM dbo.SpendItems WHERE PetId=@PetId AND SpendItemId=@SpendItemId", P("@PetId", petId), P("@SpendItemId", sourceSpendItemIds[0])).FirstOrDefault();
            if (row == null) return;
            var allowedVendors = SplitVendorNames(Convert.ToString(row["Vendor"])).ToList();
            if (allowedVendors.Count == 0) return;
            var selectedVendors = SplitVendorNames(vendor).ToList();
            var isAllowedSubset = selectedVendors.Count > 0 && selectedVendors.All(selected => allowedVendors.Any(allowed => string.Equals(allowed, selected, StringComparison.OrdinalIgnoreCase)));
            if (!isAllowedSubset) throw new ArgumentException("Budget Line Vendor Name must match vendor(s) on the selected PET line.");
        }

        private static IEnumerable<string> SplitVendorNames(string value)
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var part in (value ?? "").Split(','))
            {
                var vendor = part.Trim();
                if (vendor.Length == 0 || !seen.Add(vendor)) continue;
                yield return vendor;
            }
        }

        private static bool BudgetLineSpendItemSelectionAvailable()
        {
            var row = Db.Query("SELECT CASE WHEN OBJECT_ID('dbo.BudgetLineSpendItems','U') IS NULL THEN 0 ELSE 1 END HasTable").FirstOrDefault();
            return row != null && Convert.ToInt32(row["HasTable"]) == 1;
        }

        private static void SyncBudgetLineSourceSpendItems(int budgetLineId, List<int> sourceSpendItemIds)
        {
            if (!BudgetLineSpendItemSelectionAvailable()) return;
            var parameters = new List<SqlParameter> { P("@BudgetLineId", budgetLineId) };
            var names = sourceSpendItemIds.Select((id, index) => "@SpendItem" + index).ToArray();
            for (var index = 0; index < sourceSpendItemIds.Count; index++) parameters.Add(P(names[index], sourceSpendItemIds[index]));
            var sql = "DELETE FROM dbo.BudgetLineSpendItems WHERE BudgetLineId=@BudgetLineId";
            if (sourceSpendItemIds.Count > 0) sql += "; INSERT dbo.BudgetLineSpendItems(BudgetLineId,SpendItemId) SELECT @BudgetLineId,s.SpendItemId FROM dbo.SpendItems s JOIN dbo.BudgetLines b ON b.BudgetLineId=@BudgetLineId AND b.PetId=s.PetId WHERE s.SpendItemId IN (" + string.Join(",", names) + ")";
            Db.Execute(sql, parameters.ToArray());
        }

        private static void AttachBudgetLineSourceSpendItems(List<Dictionary<string, object>> budgetLines)
        {
            if (budgetLines == null || budgetLines.Count == 0 || !BudgetLineSpendItemSelectionAvailable()) return;
            var budgetLineIds = budgetLines.Select(row => Convert.ToInt32(row["BudgetLineId"])).Distinct().ToList();
            var parameters = new List<SqlParameter>();
            var names = budgetLineIds.Select((id, index) => "@BudgetLine" + index).ToArray();
            for (var index = 0; index < budgetLineIds.Count; index++) parameters.Add(P(names[index], budgetLineIds[index]));
            var rows = Db.Query(@"SELECT bsi.BudgetLineId,
                STUFF((SELECT ',' + CONVERT(nvarchar(20), innerBsi.SpendItemId)
                    FROM dbo.BudgetLineSpendItems innerBsi
                    WHERE innerBsi.BudgetLineId=bsi.BudgetLineId
                    ORDER BY innerBsi.SpendItemId
                    FOR XML PATH(''), TYPE).value('.','nvarchar(max)'),1,1,'') SourceSpendItemIds
                FROM dbo.BudgetLineSpendItems bsi
                WHERE bsi.BudgetLineId IN (" + string.Join(",", names) + @")
                GROUP BY bsi.BudgetLineId", parameters.ToArray());
            foreach (var row in rows)
            {
                var budgetLineId = Convert.ToInt32(row["BudgetLineId"]);
                var line = budgetLines.FirstOrDefault(item => Convert.ToInt32(item["BudgetLineId"]) == budgetLineId);
                if (line != null) line["SourceSpendItemIds"] = row["SourceSpendItemIds"];
            }
        }

        private const string DelegatedDecisionAudit = @"; UPDATE dbo.WorkflowHistory SET ActionBy=@Delegate,OnBehalfOf=@User WHERE WorkflowHistoryId=(SELECT MAX(WorkflowHistoryId) FROM dbo.WorkflowHistory WHERE PetId=@PetId);
            INSERT dbo.AuditLog(EntityType,EntityId,ActionName,UserEmail,Detail) VALUES('PET',@PetId,'DelegatedDecision',@Delegate,CONCAT('Stage=',@Stage,'; Decision=',ISNULL(@Decision,''),'; OnBehalfOf=',@User));
            COMMIT;";

        private static string DecisionBatch(string exec, string delegateEmail)
        {
            return delegateEmail == null ? exec : "SET XACT_ABORT ON; BEGIN TRAN; " + exec + DelegatedDecisionAudit;
        }

        private static void ExecutePetDecision(int petId, string stage, DecisionRequest value, string user, string delegateEmail = null)
        {
            try
            {
                Db.Execute(DecisionBatch("EXEC dbo.sp_PetDecision @PetId,@Stage,@Approve,@Comments,@User,@BudgetSourceId,@Decision", delegateEmail), P("@PetId", petId), P("@Stage", stage), P("@Approve", value.Approve), P("@Comments", value.Comments), P("@User", user), P("@BudgetSourceId", value.BudgetSourceId), P("@Decision", value.Decision), P("@Delegate", delegateEmail));
            }
            catch (SqlException ex)
            {
                if (!ProcedureParameterError(ex) || value.Decision.Equals("SendBack", StringComparison.OrdinalIgnoreCase)) throw;
                Db.Execute(DecisionBatch("EXEC dbo.sp_PetDecision @PetId,@Stage,@Approve,@Comments,@User,@BudgetSourceId", delegateEmail), P("@PetId", petId), P("@Stage", stage), P("@Approve", value.Approve), P("@Comments", value.Comments), P("@User", user), P("@BudgetSourceId", value.BudgetSourceId), P("@Decision", value.Decision), P("@Delegate", delegateEmail));
            }
        }

        private static bool ProcedureParameterError(SqlException ex)
        {
            return ex.Errors.Cast<SqlError>().Any(error => error.Number == 8144 || error.Number == 201);
        }

        private static string ValidateDecision(DecisionRequest value, bool finalApproval)
        {
            if (value == null) return "Decision details are required.";
            var decision = string.IsNullOrWhiteSpace(value.Decision) ? (value.Approve ? "Approve" : "RejectCancel") : value.Decision;
            if (!new[] { "Approve", "SendBack", "RejectCancel" }.Contains(decision, StringComparer.OrdinalIgnoreCase)) return "Select a valid decision.";
            if ((decision.Equals("SendBack", StringComparison.OrdinalIgnoreCase) || decision.Equals("RejectCancel", StringComparison.OrdinalIgnoreCase)) && string.IsNullOrWhiteSpace(value.Comments)) return "Comments / reason is required for this decision.";
            if (finalApproval && decision.Equals("Approve", StringComparison.OrdinalIgnoreCase) && !value.BudgetSourceId.HasValue) return "Select a CapEx source before approval.";
            value.Decision = decision;
            value.Approve = decision.Equals("Approve", StringComparison.OrdinalIgnoreCase);
            return null;
        }
    }
}
