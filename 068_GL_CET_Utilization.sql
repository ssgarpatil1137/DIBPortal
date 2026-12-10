USE DFM;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

CREATE OR ALTER VIEW dbo.vw_GLFundBalances AS
SELECT
 g.GLFundId,
 g.GlNumber,
 g.GlName,
 g.FundAmount,
 CAST(ISNULL(blUtilization.Amount,0)+ISNULL(contractUtilization.Amount,0) AS decimal(19,2)) ReservedAmount,
 CAST(g.FundAmount-ISNULL(blUtilization.Amount,0)-ISNULL(contractUtilization.Amount,0) AS decimal(19,2)) AvailableBalance,
 g.IsActive,
 g.CreatedUtc,
 g.CreatedBy,
 g.UpdatedUtc,
 g.UpdatedBy,
 CAST(CASE WHEN EXISTS(
  SELECT 1 FROM dbo.BudgetLines bl
  WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
 ) OR EXISTS(
  SELECT 1 FROM dbo.Projects p
  WHERE p.ProjectType=N'OPEX Contract'
   AND UPPER(LTRIM(RTRIM(ISNULL(p.ContractGlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
 ) THEN 1 ELSE 0 END AS bit) IsUsed
FROM dbo.GLFunds g
OUTER APPLY (
 SELECT SUM(bl.Cost) Amount
 FROM dbo.BudgetLines bl
 JOIN dbo.PETRequests pet ON pet.PetId=bl.PetId
 JOIN dbo.Projects p ON p.ProjectId=pet.ProjectId
 WHERE UPPER(LTRIM(RTRIM(ISNULL(bl.GlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
  AND ISNULL(bl.Status,'Active')<>'Draft'
  AND ISNULL(pet.Status,'') NOT IN ('Rejected','Cancelled')
  AND ISNULL(bl.CamStatus,'') NOT IN ('Rejected','Cancelled')
  AND ISNULL(pet.Status,'')<>'Draft'
  AND ISNULL(p.Status,'')<>'Draft'
) blUtilization
OUTER APPLY (
 SELECT SUM(p.ContractBudget) Amount
 FROM dbo.Projects p
 WHERE p.ProjectType=N'OPEX Contract'
  AND p.Status<>'Draft'
  AND UPPER(LTRIM(RTRIM(ISNULL(p.ContractGlNumber,''))))=UPPER(LTRIM(RTRIM(g.GlNumber)))
) contractUtilization;
GO
