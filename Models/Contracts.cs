using System;
using System.Collections.Generic;

namespace DFM.Web.Models
{
    public class LoginRequest { public string Email { get; set; } public string Password { get; set; } }
    public class PasswordSetupRequest { public string Email { get; set; } public string Password { get; set; } public int SecurityQuestionId { get; set; } public string SecurityAnswer { get; set; } public string ResetToken { get; set; } }
    public class ResetChallengeRequest { public string Email { get; set; } public int SecurityQuestionId { get; set; } public string SecurityAnswer { get; set; } }
    public class AuthResult { public string Token { get; set; } public string Email { get; set; } public string DisplayName { get; set; } public string[] Roles { get; set; } public bool RequiresPasswordSetup { get; set; } }
    public class RoleAssignmentRequest { public int UserId { get; set; } public string[] Roles { get; set; } }
    public class UserManagementRequest { public int? UserId { get; set; } public string Email { get; set; } public string DisplayName { get; set; } public string[] Roles { get; set; } public bool IsActive { get; set; } public bool PortalAccess { get; set; } public string Password { get; set; } public int? SecurityQuestionId { get; set; } public string SecurityAnswer { get; set; } public bool ResetSecurityQuestion { get; set; } }
    public class BudgetSourceRequest { public string Description { get; set; } public decimal Budget { get; set; } public decimal? ActualUtilization { get; set; } public decimal? LockedAmount { get; set; } public decimal? NetBalance { get; set; } }
    public class BudgetSourceCreateRequest { public string BudgetType { get; set; } public string ExternalId { get; set; } public string Description { get; set; } public decimal? Budget { get; set; } public decimal? Utilization { get; set; } public decimal? ActualUtilization { get; set; } public decimal? AvailableBudget { get; set; } public decimal? LockedAmount { get; set; } public decimal? BudgetAfterLocked { get; set; } public decimal? ClaimAmount { get; set; } public decimal? NetBalance { get; set; } }
    public class CurrencyRequest { public int? CurrencyId { get; set; } public string Code { get; set; } public string Name { get; set; } public decimal RateToLocal { get; set; } public bool IsActive { get; set; } }
    public class VendorRequest { public int? VendorId { get; set; } public string Name { get; set; } public bool IsActive { get; set; } }
    public class PlatformRequest { public int? PlatformId { get; set; } public string Name { get; set; } public string Description { get; set; } public string Department { get; set; } public bool IsActive { get; set; } }
    public class DelegationRequest { public int DelegateUserId { get; set; } public DateTime? StartDate { get; set; } public DateTime? EndDate { get; set; } }
    public class GlFundRequest { public int? GlFundId { get; set; } public string GlNumber { get; set; } public string GlName { get; set; } public decimal FundAmount { get; set; } public bool IsActive { get; set; } }
    public class OpexContractBudgetRequest { public int BudgetYear { get; set; } public decimal AnnualBudget { get; set; } public decimal CarryForwardAmount { get; set; } public decimal ReturnedAmount { get; set; } }
    public class ProjectRequest { public int? ProjectId { get; set; } public bool IsJira { get; set; } public bool SaveAsDraft { get; set; } public string JiraKey { get; set; } public string ProjectName { get; set; } public string ProjectType { get; set; } public string AccountableExecLead { get; set; } public string AccountableExec { get; set; } public string SmeLead { get; set; } public string ProjectSize { get; set; } public string ProjectSizingScores { get; set; } public string ProjectManager { get; set; } public string BudgetType { get; set; } public int? BudgetSourceId { get; set; } public bool IsOpexContract { get; set; } public int? PlatformId { get; set; } public int? VendorId { get; set; } public string ContractNumber { get; set; } public DateTime? ContractStartDate { get; set; } public DateTime? ContractEndDate { get; set; } public decimal? ContractBudget { get; set; } public string ContractGlNumber { get; set; } public string MemoCamId { get; set; } public string MemoCamStatus { get; set; } public string LpoSoNumber { get; set; } public string ContractDescription { get; set; } public string ContractStatus { get; set; } }
    public class PetRequest { public int? PetId { get; set; } public int ProjectId { get; set; } public bool SaveAsDraft { get; set; } public string Code { get; set; } public decimal RequestedAmount { get; set; } public string Currency { get; set; } public string VendorName { get; set; } public bool VendorNameOnly { get; set; } public string Comments { get; set; } public bool? ReviewRequired { get; set; } public bool? SkipApproval { get; set; } public string ReviewerEmail { get; set; } public string ApproverEmail { get; set; } public string BudgetType { get; set; } public int? BudgetSourceId { get; set; } public List<SpendItemRequest> SpendItems { get; set; } }
    public class PetAssignmentRequest { public string ReviewerEmail { get; set; } public string ApproverEmail { get; set; } }
    public class SpendItemRequest { public int? SpendItemId { get; set; } public int PetId { get; set; } public string SerialNo { get; set; } public DateTime? LineDate { get; set; } public string LineId { get; set; } public string Department { get; set; } public string Head { get; set; } public string Topic { get; set; } public string Vendor { get; set; } public string Description { get; set; } public string CostType { get; set; } public string UnitType { get; set; } public decimal Units { get; set; } public decimal UnitPrice { get; set; } public string Currency { get; set; } public decimal ForeignAmount { get; set; } public decimal ExchangeRate { get; set; } public decimal AedAmount { get; set; } public decimal ContingencyPercent { get; set; } public decimal FinalAed { get; set; } public int? YearlyRecurrence { get; set; } public string GlNumber { get; set; } }
    public class PetUploadRowRequest { public int? SpendItemId { get; set; } public string ProjectId { get; set; } public string PetReference { get; set; } public string SerialNo { get; set; } public DateTime? LineDate { get; set; } public string LineId { get; set; } public string Department { get; set; } public string Currency { get; set; } public string Head { get; set; } public string Topic { get; set; } public string Vendor { get; set; } public string Description { get; set; } public string CostType { get; set; } public string UnitType { get; set; } public decimal Units { get; set; } public decimal UnitPrice { get; set; } public decimal ForeignAmount { get; set; } public decimal ExchangeRate { get; set; } public decimal AedAmount { get; set; } public decimal ContingencyPercent { get; set; } public decimal FinalAed { get; set; } public int? YearlyRecurrence { get; set; } public string GlNumber { get; set; } public bool? ReviewRequired { get; set; } }
    public class DecisionRequest { public string Comments { get; set; } public bool Approve { get; set; } public string Decision { get; set; } public int? BudgetSourceId { get; set; } }
    public class BudgetLineRequest { public int? BudgetLineId { get; set; } public int PetId { get; set; } public bool SaveAsDraft { get; set; } public string Vendor { get; set; } public List<int> SourceSpendItemIds { get; set; } public string Justification { get; set; } public decimal Cost { get; set; } public string Currency { get; set; } public string GlNumber { get; set; } public string PetReference { get; set; } public string CamId { get; set; } public string CamStatus { get; set; } public DateTime? CamCreatedDate { get; set; } public DateTime? CamApprovedDate { get; set; } public string CamComments { get; set; } public string LpoRequest { get; set; } public DateTime? LpoIssueDate { get; set; } public string LpoComments { get; set; } }
    public class InvoiceRequest
    {
        public int? InvoiceId { get; set; }
        public int? ProjectId { get; set; }
        public int? BudgetLineId { get; set; }
        public bool SaveAsDraft { get; set; }
        public string VendorName { get; set; }
        public string Justification { get; set; }
        public string GlNumber { get; set; }
        public string InvoiceMemoNumber { get; set; }
        public string InvoiceNumber { get; set; }
        public decimal InvoiceAmount { get; set; }
        public string InvoiceStatus { get; set; }
        public DateTime? PaymentDate { get; set; }
        public DateTime? InvoiceDate { get; set; }
        public DateTime? VendorSubmissionDate { get; set; }
        public string Department { get; set; }
    }
    public class NonProjectOpexRequest
    {
        public string Initiative { get; set; } public string Platform { get; set; } public string LineItem { get; set; } public string EpmId { get; set; }
        public string BudgetType { get; set; } public string OpexReference { get; set; } public string GlNumber { get; set; } public decimal? BudgetApprovedAed { get; set; }
        public string MemoCamId { get; set; } public decimal AmountApprovedAed { get; set; } public string Vendor { get; set; } public DateTime? DateRaised { get; set; }
        public string LpoSoNumber { get; set; } public DateTime? PoDate { get; set; } public string AmsNumber { get; set; } public string CamStatus { get; set; }
        public string Description { get; set; } public string InvoiceMemoNumber { get; set; } public string InvoiceNumber { get; set; } public decimal? InvoiceAmountAed { get; set; }
        public DateTime? InvoiceDate { get; set; } public DateTime? InvoiceEntryProcessDate { get; set; } public string InvoiceStatus { get; set; }
        public string InvoiceDescription { get; set; } public string Folder { get; set; } public string HandledBy { get; set; } public string Column1 { get; set; }
    }
}
