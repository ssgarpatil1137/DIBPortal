using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Linq;

namespace DFM.Web.Infrastructure
{
    public static class AmountValidation
    {
        public static void ValidatePetRequestAmount(int projectId, int? petId, decimal requestedAmount)
        {
            if (requestedAmount <= 0) throw new ArgumentException("A positive PET amount is required.");

            var project = Db.Query(@"SELECT b.Budget FROM dbo.Projects p LEFT JOIN dbo.BudgetSources b ON b.BudgetSourceId=p.BudgetSourceId WHERE p.ProjectId=@ProjectId", P("@ProjectId", projectId)).FirstOrDefault();
            if (project == null) throw new ArgumentException("Project was not found.");

            var projectBudget = ToDecimal(project["Budget"]);
            if (projectBudget > 0 && requestedAmount > projectBudget)
                throw new ArgumentException("PET Request amount exceeds the Project Budget. Project Budget: " + Money(projectBudget) + "; entered amount: " + Money(requestedAmount) + ".");

            if (!petId.HasValue) return;
            var budgetLineTotal = ScalarDecimal("SELECT ISNULL(SUM(Cost),0) Amount FROM dbo.BudgetLines WHERE PetId=@PetId", P("@PetId", petId.Value));
            if (budgetLineTotal > requestedAmount)
                throw new ArgumentException("PET Request amount is below the existing Budget Line total for this PET Reference. Existing Budget Lines total: " + Money(budgetLineTotal) + "; entered PET amount: " + Money(requestedAmount) + ".");
        }

        public static void ValidateSpendItemAmount(int petId, int? spendItemId, decimal finalItemAmount)
        {
            var pet = Db.Query(@"SELECT pet.ProjectId,pet.Status FROM dbo.PETRequests pet WHERE pet.PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
            if (pet == null) throw new ArgumentException("PET request was not found.");
            if (string.Equals(Convert.ToString(pet["Status"]), "Draft", StringComparison.OrdinalIgnoreCase)) return;

            var existingSpendTotal = ScalarDecimal("SELECT ISNULL(SUM(FinalAedAmount),0) Amount FROM dbo.SpendItems WHERE PetId=@PetId AND (@SpendItemId IS NULL OR SpendItemId<>@SpendItemId)", P("@PetId", petId), P("@SpendItemId", spendItemId));
            ValidatePetRequestAmount(Convert.ToInt32(pet["ProjectId"]), petId, existingSpendTotal + finalItemAmount);
        }

        public static void ValidateBudgetLineAmount(int petId, int? budgetLineId, decimal cost)
        {
            ValidateBudgetLineAmount(petId, budgetLineId, cost, null);
        }

        public static void ValidateBudgetLineAmount(int petId, int? budgetLineId, decimal cost, IEnumerable<int> sourceSpendItemIds)
        {
            ValidateBudgetLineAmount(petId, budgetLineId, cost, sourceSpendItemIds, null);
        }

        public static void ValidateBudgetLineAmount(int petId, int? budgetLineId, decimal cost, IEnumerable<int> sourceSpendItemIds, string glNumber)
        {
            if (cost <= 0) throw new ArgumentException("A positive Budget Line amount is required.");

            var pet = Db.Query("SELECT Code,RequestedAmount FROM dbo.PETRequests WHERE PetId=@PetId", P("@PetId", petId)).FirstOrDefault();
            if (pet == null) throw new ArgumentException("PET request was not found.");

            var spendItemId = (sourceSpendItemIds ?? Enumerable.Empty<int>()).FirstOrDefault(id => id > 0);
            var approvedAmount = ApprovedBudgetLineBaseAmount(petId, pet, spendItemId);
            var existingBudgetLines = ExistingBudgetLineAmount(petId, budgetLineId, spendItemId);
            var available = approvedAmount - existingBudgetLines;
            if (cost > available)
                throw new ArgumentException("Budget Line amount exceeds the available balance for PET Reference " + Convert.ToString(pet["Code"]) + ". Available balance: " + Money(Math.Max(available, 0)) + "; entered amount: " + Money(cost) + ".");

            ValidateGlBudgetLineAmount(budgetLineId, cost, glNumber);
        }

        private static void ValidateGlBudgetLineAmount(int? budgetLineId, decimal cost, string glNumber)
        {
            glNumber = (glNumber ?? "").Trim();
            if (string.IsNullOrWhiteSpace(glNumber)) return;
            var gl = Db.Query(@"SELECT FundAmount,IsActive FROM dbo.GLFunds WHERE UPPER(LTRIM(RTRIM(GlNumber)))=UPPER(LTRIM(RTRIM(@GlNumber)))", P("@GlNumber", glNumber)).FirstOrDefault();
            if (gl == null) throw new ArgumentException("Selected GL is not active or was not found.");
            var keepingExistingInactiveGl = budgetLineId.HasValue && ScalarDecimal(@"SELECT COUNT(1) Amount FROM dbo.BudgetLines WHERE BudgetLineId=@BudgetLineId AND UPPER(LTRIM(RTRIM(ISNULL(GlNumber,''))))=UPPER(LTRIM(RTRIM(@GlNumber)))", P("@BudgetLineId", budgetLineId), P("@GlNumber", glNumber)) > 0;
            if (!Convert.ToBoolean(gl["IsActive"]) && !keepingExistingInactiveGl) throw new ArgumentException("Selected GL is not active or was not found.");
            var used = ScalarDecimal(@"SELECT ISNULL(SUM(bl.Cost),0) Amount
                FROM dbo.BudgetLines bl
                JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
                WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(@GlNumber)))
                    AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled')
                    AND ISNULL(bl.Status,'Active')<>'Draft'
                    AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
                    AND (@BudgetLineId IS NULL OR bl.BudgetLineId<>@BudgetLineId)", P("@GlNumber", glNumber), P("@BudgetLineId", budgetLineId));
            var available = ToDecimal(gl["FundAmount"]) - used;
            if (cost > available)
                throw new ArgumentException("Budget Line amount exceeds the available GL balance for " + glNumber + ". Available GL balance: " + Money(Math.Max(available, 0)) + "; entered amount: " + Money(cost) + ".");
        }

            public static void ValidateInvoiceAmount(int budgetLineId, int? invoiceId, decimal invoiceAmount)
            {
                if (invoiceAmount <= 0) throw new ArgumentException("A positive Invoice amount is required.");

                var budgetLine = Db.Query("SELECT Cost FROM dbo.BudgetLines WHERE BudgetLineId=@BudgetLineId", P("@BudgetLineId", budgetLineId)).FirstOrDefault();
                if (budgetLine == null) throw new ArgumentException("Budget Line was not found.");

                var budgetLineCost = ToDecimal(budgetLine["Cost"]);
                var existingInvoiceTotal = ScalarDecimal("SELECT ISNULL(SUM(InvoiceAmount),0) Amount FROM dbo.Invoices WHERE BudgetLineId=@BudgetLineId AND InvoiceStatus<>'Draft' AND (@InvoiceId IS NULL OR InvoiceId<>@InvoiceId)", P("@BudgetLineId", budgetLineId), P("@InvoiceId", invoiceId));
                var available = budgetLineCost - existingInvoiceTotal;
                if (invoiceAmount > available)
                throw new ArgumentException("Invoice amount exceeds the available Budget Line balance. Available balance: " + Money(Math.Max(available, 0)) + "; entered amount: " + Money(invoiceAmount) + ".");
            }

        private static decimal ApprovedBudgetLineBaseAmount(int petId, Dictionary<string, object> pet, int spendItemId)
        {
            if (spendItemId > 0)
            {
                var spendItem = Db.Query("SELECT FinalAedAmount Amount FROM dbo.SpendItems WHERE PetId=@PetId AND SpendItemId=@SpendItemId", P("@PetId", petId), P("@SpendItemId", spendItemId)).FirstOrDefault();
                if (spendItem == null) throw new ArgumentException("Selected PET line was not found.");
                return ToDecimal(spendItem["Amount"]);
            }
            var spendTotal = ScalarDecimal("SELECT ISNULL(SUM(FinalAedAmount),0) Amount FROM dbo.SpendItems WHERE PetId=@PetId", P("@PetId", petId));
            return spendTotal > 0 ? spendTotal : ToDecimal(pet["RequestedAmount"]);
        }

        private static decimal ExistingBudgetLineAmount(int petId, int? budgetLineId, int spendItemId)
        {
            if (spendItemId > 0 && BudgetLineSpendItemSelectionAvailable())
                return ScalarDecimal(@"SELECT ISNULL(SUM(b.Cost),0) Amount
                    FROM dbo.BudgetLines b
                    JOIN dbo.BudgetLineSpendItems bsi ON bsi.BudgetLineId=b.BudgetLineId
                    WHERE b.PetId=@PetId AND ISNULL(b.Status,'Active')<>'Draft' AND bsi.SpendItemId=@SpendItemId AND (@BudgetLineId IS NULL OR b.BudgetLineId<>@BudgetLineId)", P("@PetId", petId), P("@SpendItemId", spendItemId), P("@BudgetLineId", budgetLineId));
            return ScalarDecimal("SELECT ISNULL(SUM(Cost),0) Amount FROM dbo.BudgetLines WHERE PetId=@PetId AND ISNULL(Status,'Active')<>'Draft' AND (@BudgetLineId IS NULL OR BudgetLineId<>@BudgetLineId)", P("@PetId", petId), P("@BudgetLineId", budgetLineId));
        }

        private static bool BudgetLineSpendItemSelectionAvailable()
        {
            var row = Db.Query("SELECT CASE WHEN OBJECT_ID('dbo.BudgetLineSpendItems','U') IS NULL THEN 0 ELSE 1 END HasTable").FirstOrDefault();
            return row != null && Convert.ToInt32(row["HasTable"]) == 1;
        }

        private static decimal ScalarDecimal(string sql, params SqlParameter[] parameters)
        {
            var row = Db.Query(sql, parameters).FirstOrDefault();
            return row == null ? 0 : ToDecimal(row["Amount"]);
        }

        private static decimal ToDecimal(object value)
        {
            return value == null || value == DBNull.Value ? 0 : Convert.ToDecimal(value);
        }

        private static string Money(decimal amount)
        {
            return "AED " + amount.ToString("N2");
        }

        private static SqlParameter P(string name, object value) { return new SqlParameter(name, Db.Value(value)); }
    }
}