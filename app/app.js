(function () {
  "use strict";
  angular
    .module("dfmApp", [])
    .directive("falconSelect2", function ($timeout) {
      return {
        restrict: "A",
        require: "ngModel",
        link: function (scope, element, attributes, ngModel) {
          var closeAfterSelection = function () {
            $timeout(function () {
              if (element.data("select2")) element.select2("close");
            }, 0, false);
          };
          if (attributes.closeAfterSelect === "true") element.on("select2:select", closeAfterSelection);
          $timeout(function () {
            element.select2({ width: "100%", placeholder: attributes.placeholder || "Select an option", allowClear: true });
          }, 0, false);
          // Angular's own select/ngOptions directive already listens for native "change" and updates
          // ngModel (translating ng-options "as" values correctly); do not also set the view value
          // from element.val() here - for ng-options selects that raw DOM value is an internal index,
          // not the real bound value, and overwriting ngModel with it corrupted budgetSourceId.
          scope.$on("$destroy", function () {
            if (attributes.closeAfterSelect === "true") element.off("select2:select", closeAfterSelection);
            if (element.data("select2")) element.select2("destroy");
          });
        },
      };
    })
    .directive("fileChange", function () {
      return {
        restrict: "A",
        link: function (scope, element, attrs) {
          element.on("change", function () {
            var files = element[0].files;
            var file = files && files[0];
            scope.$apply(function () { scope.$eval(attrs.fileChange, { $file: file, $files: files }); });
          });
        },
      };
    })
    .factory("dfmSessionInterceptor", function ($q, $rootScope) {
      function isApi(config) { return /^api\//i.test(config && config.url || ""); }
      // Login/setup/reset return 401 for bad credentials, so only api/auth/session counts as a session check.
      function isAnonymousAuth(config) { var url = config && config.url || ""; return /^api\/auth\//i.test(url) && !/^api\/auth\/session/i.test(url); }
      return {
        response: function (response) {
          var config = response && response.config || {};
          if (isApi(config) && !isAnonymousAuth(config)) {
            $rootScope.$broadcast("dfm:serverTouched");
            var method = String(config.method || "GET").toUpperCase();
            if (method !== "GET" && !/\/preview$/i.test(config.url)) $rootScope.$broadcast("dfm:dataChanged");
          }
          return response;
        },
        responseError: function (response) {
          var config = response && response.config || {};
          if (response && response.status === 401 && isApi(config) && !isAnonymousAuth(config)) $rootScope.$broadcast("dfm:sessionExpired");
          return $q.reject(response);
        },
      };
    })
    .config(function ($httpProvider) {
      $httpProvider.interceptors.push("dfmSessionInterceptor");
    })
    .controller("PortfolioController", function ($http, $timeout, $q, $scope, $interval) {
      var vm = this;
      vm.session = null;
      var rememberedEmail = rememberedLoginEmail();
      var rememberedPassword = rememberedLoginPassword();
      vm.auth = { mode: "login", email: rememberedEmail, password: rememberedPassword, rememberMe: !!rememberedEmail };
      vm.questions = [
        { securityQuestionId: 1, question: "What was the name of your first school?" },
        { securityQuestionId: 2, question: "In which city were you born?" },
        { securityQuestionId: 3, question: "What is the name of your childhood best friend?" },
      ];
      vm.today = new Date();
      vm.tab = "portfolio";
      vm.reportSection = "overview";
      vm.reportSections = {
        overview: { title: "Executive Overview", description: "Portfolio health, financial position, and immediate priorities." },
        approval: { title: "Approval Monitoring", description: "Pending CAM and LPO records requiring follow-up." },
        "financial-pets": { title: "PET Disposition", description: "Approved, in-flight, and rejected PET requests." },
        "financial-capex": { title: "CAPEX Budget Utilization", description: "Approved commitments against the CAPEX budget." },
        "financial-opex": { title: "OPEX Budget Utilization", description: "Approved commitments against the OPEX budget." },
        "financial-invoices": { title: "Invoice Position", description: "Outstanding and settled invoices across the portfolio." },
        "financial-years": { title: "Multi-Year Expenditure", description: "Invoice expenditure by year, department, vendor, platform, and project." },
        vendor: { title: "Vendor Spend", description: "Awarded value, utilization, outstanding balance, and pending items by vendor." },
        "platform-contracts": { title: "Platform-Wise OPEX Contracts", description: "Contract and invoice exposure grouped by platform." },
        "contract-register": { title: "Contract Register", description: "OPEX Contract status, value, expiry, and invoice position." },
        projects: { title: "Project Details", description: "Search and review project ownership, budget, PET, and invoice information." },
      };
      vm.demo = true;
      vm.search = "";
      vm.statusFilter = "";
      vm.viewFilter = "my";
      vm.contractYearFilter = "";
      vm.page = 1;
      vm.pageSize = 10;
      vm.pageCount = 1;
      vm.filteredCount = 0;
      vm.visibleProjects = [];
      vm.visibleOpexContracts = [];
      vm.projectGroups = [];
      vm.approvalItems = [];
      vm.approvalSearch = "";
      vm.approvalPage = 1;
      vm.approvalPageSize = 10;
      vm.approvalPageCount = 1;
      vm.approvalFilteredCount = 0;
      vm.visibleApprovalItems = [];
      vm.approvalSelection = {};
      vm.bulkDecisionItems = [];
      vm.decisionPetRows = [];
      vm.decisionSelection = {};
      vm.budgetLineSpendDetails = [];
      vm.budgetLineVendorOptions = [];
      vm.budgetLineSelectedSpendItems = {};
      vm.budgetLineDocumentTypes = [
        { key: "cam", label: "CAM", entityType: "BudgetLineCAM" },
        { key: "lpo", label: "LPO", entityType: "BudgetLineLPO" },
      ];
      vm.budgetLineDocumentFiles = {};
      vm.invoiceDocumentFile = null;
      var maxUploadBytes = 50 * 1024 * 1024;
      vm.budgetSearch = "";
      vm.budgetPage = 1;
      vm.budgetPageSize = 50;
      vm.budgetPageCount = 1;
      vm.budgetFilteredCount = 0;
      vm.visibleBudgets = [];
      vm.selectedBudgetUsageSource = null;
      vm.selectedBudgetUsageRows = [];
      vm.reportProjectId = "";
      vm.reportProjectSearch = "";
      vm.reportProjectStatusFilter = "";
      vm.reportProjectBudgetTypeFilter = "";
      vm.reportProjectPlatformFilter = "";
      vm.reportProjectDepartmentFilter = undefined;
      vm.reportPlatformOptions = [];
      vm.reportDepartmentOptions = [];
      vm.platformReportRows = [];
      vm.contractReportRows = [];
      vm.reportProjectPage = 1;
      vm.reportProjectPageSize = 10;
      vm.reportProjectPageCount = 1;
      vm.reportProjectFilteredCount = 0;
      vm.visibleReportProjects = [];
      vm.reportProjectSort = { key: "projectName", desc: false };
      vm.expenditureYear = undefined;
      vm.expenditureStartDate = null;
      vm.expenditureEndDate = null;
      vm.expenditureDimension = "department";
      vm.expenditureDepartmentFilter = undefined;
      vm.expenditurePlatformFilter = undefined;
      vm.expenditureYearOptions = [];
      vm.expenditurePlatformOptions = [];
      vm.dimensionExpenditureRows = [];
      vm.departmentProjectRows = [];
      vm.expenditureSummary = { invoiceCount: 0, capex: 0, opex: 0, total: 0 };
      vm.platformReportSearch = "";
      vm.platformReportSort = { key: "name", desc: false };
      vm.platformReportPage = 1;
      vm.platformReportPageSize = 10;
      vm.platformReportPageCount = 1;
      vm.platformReportFilteredCount = 0;
      vm.visiblePlatformReportRows = [];
      vm.contractReportSearch = "";
      vm.contractReportStatusFilter = "";
      vm.contractReportSort = { key: "expiry", desc: false };
      vm.contractReportPage = 1;
      vm.contractReportPageSize = 10;
      vm.contractReportPageCount = 1;
      vm.contractReportFilteredCount = 0;
      vm.visibleContractReportRows = [];
      vm.activeOpexContractCount = 0;
      vm.reportMetrics = angular.copy(vm.metrics || {});
      vm.reportBudgetUsage = [];
      vm.reportSummary = {};
      vm.reportDetailProject = null;
      vm.reportDetailBudgetUsage = [];
      vm.reportDetailSummary = {};
      vm.approvalMonitorSource = [];
      vm.approvalMonitorLoading = false;
      vm.approvalMonitorLoaded = false;
      vm.approvalMonitorError = "";
      vm.approvalMonitorSummary = {};
      vm.approvalMonitorFilter = "";
      vm.approvalMonitorSearch = "";
      vm.approvalMonitorSortKey = "pendingDays";
      vm.approvalMonitorSortDesc = true;
      vm.approvalMonitorPage = 1;
      vm.approvalMonitorPageSize = 10;
      vm.approvalMonitorPageCount = 1;
      vm.approvalMonitorFilteredCount = 0;
      vm.approvalMonitorFilteredTotal = 0;
      vm.visibleApprovalMonitorRows = [];
      vm.vendor360LineSource = [];
      vm.vendor360LinesLoaded = false;
      vm.vendor360LineError = "";
      vm.vendorInvoiceSource = [];
      vm.vendorInvoicesLoaded = false;
      vm.vendorInvoiceError = "";
      vm.vendorSpendRows = [];
      vm.vendorSpendSummary = {};
      vm.vendorSpendSearch = "";
      vm.vendorPendingFilter = "";
      vm.vendorSort = { key: "rank", desc: false };
      vm.vendorSpendPage = 1;
      vm.vendorSpendPageSize = 10;
      vm.vendorSpendPageCount = 1;
      vm.vendorSpendFilteredCount = 0;
      vm.visibleVendorSpendRows = [];
      vm.selectedVendorKey = "";
      vm.vendor360 = null;
      vm.vendor360Tab = "projects";
      vm.vendor360Search = "";
      vm.vendor360SortKey = "project";
      vm.vendor360SortDesc = false;
      vm.vendor360Page = 1;
      vm.vendor360PageSize = 10;
      vm.vendor360PageCount = 1;
      vm.vendor360FilteredCount = 0;
      vm.visibleVendor360Rows = [];
      vm.vendorContractsVendor = null;
      vm.vendorContracts = [];
      vm.vendorContractsLoading = false;
      vm.vendorContractsError = "";
      vm.roleUsers = [];
      vm.delegators = [];
      vm.delegation = null;
      vm.delegationCandidates = [];
      vm.receivedDelegations = [];
      vm.roleSearch = "";
      vm.roleFilter = "";
      vm.roleStatusFilter = "";
      vm.roleSort = { key: "displayName", desc: false };
      vm.rolePage = 1;
      vm.rolePageSize = 20;
      vm.rolePageCount = 1;
      vm.roleFilteredCount = 0;
      vm.visibleRoleUsers = [];
      vm.roleSummary = { reviewer: 0, approver: 0, admin: 0 };
      vm.availableManagedRoles = ["Reviewer", "Approver", "Admin"];
      vm.currencySearch = "";
      vm.currencyPage = 1;
      vm.currencyPageSize = 20;
      vm.currencyPageCount = 1;
      vm.currencyFilteredCount = 0;
      vm.visibleCurrencies = [];
      vm.vendorSearch = "";
      vm.vendorPage = 1;
      vm.vendorPageSize = 20;
      vm.vendorPageCount = 1;
      vm.vendorFilteredCount = 0;
      vm.visibleVendors = [];
      vm.platforms = [];
      vm.platformSearch = "";
      vm.platformPage = 1;
      vm.platformPageSize = 20;
      vm.platformPageCount = 1;
      vm.platformFilteredCount = 0;
      vm.visiblePlatforms = [];
      vm.glFunds = [];
      vm.nonProjectOpex = [];
      vm.glSearch = "";
      vm.glPage = 1;
      vm.glPageSize = 20;
      vm.glPageCount = 1;
      vm.glFilteredCount = 0;
      vm.visibleGlFunds = [];
      vm.glUtilizationRows = [];
      vm.glUtilizationTotal = 0;
      vm.selectedGlUtilization = null;
      vm.departmentOptions = ["Business", "CET", "CIO Office", "Core", "CRM", "CTO", "Data", "EA&I", "EIS", "Governance", "Risk", "RTB", "Test Gov."];
      vm.unitTypeOptions = ["Nos", "Man Days", "Man Months", "Calender Months", "Fixed Scope"];
      vm.costTypeOptions = [
        "Hardware Purchase", "Hardware Rental", "Hardware AMC", "Software License Purchase", "Software License Subscription", "Software License AMC", "Escrow Agreement",
        "Project Management Services", "Business Analysis", "Architecture /Design", "SME Consulting Services", "Training", "in Months", "Application/Interface Development",
        "Software Customization", "Software Installation & Configuration", "Hardware Installation & Configuration", "Annual Support Operations", "QA Functional Testing",
        "QA Integration Testing", "QA Performance Testing", "QA Load Testing", "QA Test Automation", "SEC Penetration Testing", "UAT Functional Testing",
        "Professional Certification", "Quality Assurance (External)", "Travel & Accommodation", "Premises Rent", "Premises Fit out",
      ];
      vm.projectSizingLevels = [
        { key: "low", label: "Low", score: 1 },
        { key: "medium", label: "Medium", score: 3 },
        { key: "high", label: "High", score: 5 },
      ];
      vm.projectSizingCriteria = [
        { key: "technical", label: "Technical / Service Complexity", weight: 20, low: "Existing Platform, Proven Tech", medium: "Some custom design, novelty", high: "New / Unproven tech, Complex Integration" },
        { key: "regulatory", label: "Regulatory / Compliance / Security", weight: 20, low: "No regulated data, Standard Security", medium: "Compliance, Privacy Requirement", high: "High Regulatory, Audit Exposure" },
        { key: "stakeholder", label: "Stakeholder Complexity", weight: 15, low: "Single Business Owner, Aligned", medium: "Multiple BUs, Competing Priorities", high: "Many Stakeholders, Divergent Interests" },
        { key: "resource", label: "Resource / Capability Dependency", weight: 15, low: "Skills available internally", medium: "Some External Specialist", high: "Critical niche skills, Major hiring" },
        { key: "scale", label: "Scale / Reliability / Performance", weight: 15, low: "Non critical, Degradation acceptable", medium: "Normal Production SLAs", high: "Mission-critical, Strict HA/SLA" },
        { key: "interdependencies", label: "Interdependencies / Portfolio", weight: 10, low: "Standalone, Few Dependencies", medium: "Some Upstream/Downstream deps", high: "Foundational, Impact many initiatives, Strict HA/SLA" },
        { key: "budget", label: "Budget / Contract Complexity", weight: 5, low: "Small Budget, Simple Procurement", medium: "Multi-Phase funding, Complex terms", high: "Large Capital, Strategic supplier" },
      ];
      vm.yearlyRecurrenceOptions = [1, 2, 3, 4, 5];
      vm.tabs = [
        { id: "portfolio", label: "Portfolio", icon: "layout-dashboard", roles: ["Requestor", "Reviewer", "Approver", "Admin", "Master"] },
        { id: "opexContracts", label: "OPEX Contracts", icon: "file-text", roles: ["Requestor", "Reviewer", "Approver", "Admin", "Master"] },
        { id: "approvals", label: "Approvals", icon: "stamp", roles: ["Reviewer", "Approver"] },
        { id: "budgets", label: "CAPEX / OPEX", icon: "landmark", roles: ["Admin", "Master"] },
        { id: "currencies", label: "Currency", icon: "coins", roles: ["Admin", "Master"] },
        { id: "vendors", label: "Vendors", icon: "store", roles: ["Admin", "Master"] },
        { id: "platforms", label: "Platform Master", icon: "layers", roles: ["Admin", "Master"] },
        { id: "gl", label: "GL Management", icon: "badge-dollar-sign", roles: ["Admin", "Master"] },
        { id: "roles", label: "User management", icon: "users", roles: ["Admin", "Master"] },
        {
          id: "reports",
          label: "Dashboard",
          icon: "chart-no-axes-combined",
          roles: ["Requestor", "Reviewer", "Approver", "Admin", "Master"],
        },
      ];
      vm.navTabs = [];
      vm.navOpen = true;
      vm.topbarMenuOpen = false;
      vm.stages = ["ITA", "Design", "Develop", "UAT", "Staging", "Live"];
      vm.metrics = {
        projectsRegistered: 0,
        activeProjects: 0,
        petsApproved: 0,
        petsOnTrack: 0,
        petsRejected: 0,
        invoicesRaised: 0,
        invoicesOutstanding: 0,
        invoicesSettled: 0,
        capexBudget: 0,
        capexUtilized: 0,
        opexBudget: 0,
        opexUtilized: 0,
      };
      vm.budgets = [];
      vm.budgetSourcesLoaded = false;
      vm.currencies = [];
      vm.vendors = [];
      vm.jira = [];
      vm.projects = [];

      vm.pageTitle = function () {
        if (vm.tab === "reports") return (vm.reportSections[vm.reportSection] || vm.reportSections.overview).title;
        return {
          portfolio: "Projects & Financial Workflow",
          opexContracts: "OPEX Contract Register",
          approvals: "PET Review & Approval Queue",
          budgets: "Budget Source Control",
          currencies: "Currency Maintenance",
          vendors: "Vendor Maintenance",
          platforms: "Platform Maintenance",
          roles: "User Management",
        }[vm.tab];
      };
      function clearSessionData() {
        vm.projects = [];
        vm.visibleProjects = [];
        vm.visibleOpexContracts = [];
        vm.projectGroups = [];
        vm.approvalItems = [];
        vm.visibleApprovalItems = [];
        vm.approvalSelection = {};
        vm.bulkDecisionItems = [];
        vm.decisionPetRows = [];
        vm.decisionSelection = {};
        vm.budgets = [];
        vm.budgetSourcesLoaded = false;
        vm.visibleBudgets = [];
        vm.budgetUsage = [];
        vm.nonProjectBudgetUsage = [];
        vm.budgetInvoiceUsage = [];
        vm.nonProjectOpex = [];
        vm.jira = [];
        vm.vendors = [];
        vm.currencies = [];
        vm.platforms = [];
        vm.glFunds = [];
        vm.glUtilizationRows = [];
        vm.selectedGlUtilization = null;
        vm.roleUsers = [];
        vm.visibleRoleUsers = [];
        vm.roleSummary = { reviewer: 0, approver: 0, admin: 0 };
        vm.availableManagedRoles = [];
        vm.delegators = [];
        vm.delegation = null;
        vm.delegationCandidates = [];
        vm.receivedDelegations = [];
        vm.userDirectory = [];
        vm.approvalMonitorSource = [];
        vm.visibleApprovalMonitorRows = [];
        vm.approvalMonitorSummary = {};
        vm.approvalMonitorLoaded = false;
        vm.vendor360LineSource = [];
        vm.vendor360LinesLoaded = false;
        vm.vendorInvoiceSource = [];
        vm.vendorInvoicesLoaded = false;
        vm.vendorSpendRows = [];
        vm.visibleVendorSpendRows = [];
        vm.vendorSpendSummary = {};
        vm.vendorContracts = [];
        vm.vendorContractsVendor = null;
        vm.selectedProject = null;
        vm.selectedPet = null;
        vm.selectedVendor = null;
        vm.selectedVendorKey = "";
        vm.vendor360 = null;
        vm.vendor360Search = "";
        vm.vendor360Page = 1;
        vm.vendor360Tab = "projects";
        vm.vendor360SortKey = "project";
        vm.vendor360SortDesc = false;
        vm.vendor360FilteredCount = 0;
        vm.visibleVendor360Rows = [];
        vm.selectedBudgetUsageSource = null;
        vm.selectedBudgetUsageRows = [];
        vm.reportBudgetUsage = [];
        vm.reportSummary = {};
        vm.visibleReportProjects = [];
        vm.reportDetailProject = null;
        vm.reportDetailBudgetUsage = [];
        vm.reportDetailSummary = {};
        vm.reportPlatformOptions = [];
        vm.platformReportRows = [];
        vm.contractReportRows = [];
        vm.reportSection = "overview";
        vm.platformReportSearch = "";
        vm.contractReportSearch = "";
        vm.contractReportStatusFilter = "";
        vm.projectActivity = [];
        vm.budgetLineSpendDetails = [];
        vm.budgetLineVendorOptions = [];
        vm.budgetLineSelectedSpendItems = {};
        vm.budgetLineDocumentFiles = {};
        vm.invoiceDocumentFile = null;
        vm.uploadPreview = [];
        vm.uploadFiles = [];
        vm.uploadFile = null;
        vm.petRowEditor = null;
        vm.approvalMonitorFilter = "";
        vm.approvalMonitorSearch = "";
        vm.approvalMonitorSortKey = "pendingDays";
        vm.approvalMonitorSortDesc = true;
        vm.approvalMonitorPage = 1;
        vm.reportProjectSearch = "";
        vm.reportProjectStatusFilter = "";
        vm.reportProjectBudgetTypeFilter = "";
        vm.reportProjectPlatformFilter = "";
        vm.reportProjectDepartmentFilter = undefined;
        vm.reportProjectPage = 1;
        vm.reportProjectSort = { key: "projectName", desc: false };
        vm.platformReportSearch = "";
        vm.platformReportSort = { key: "name", desc: false };
        vm.platformReportPage = 1;
        vm.contractReportSearch = "";
        vm.contractReportStatusFilter = "";
        vm.contractReportSort = { key: "expiry", desc: false };
        vm.contractReportPage = 1;
        vm.activeOpexContractCount = 0;
        vm.vendorSpendSearch = "";
        vm.vendorPendingFilter = "";
        vm.modal = null;
        vm.form = {};
        vm.metrics = emptyReportMetrics();
        vm.reportMetrics = emptyReportMetrics();
        vm.search = "";
        vm.statusFilter = "";
        vm.viewFilter = "my";
        vm.contractYearFilter = "";
        vm.tab = "portfolio";
        vm.reportSection = "overview";
        vm.navOpen = true;
      }
      vm.authTitle = function () { return vm.auth.mode === "setup" && vm.auth.requiredSetup ? "Complete required reset" : { login: "Sign in", setup: "Create your password", reset: "Verify your identity", complete: "Choose a new password" }[vm.auth.mode]; };
      vm.authHelp = function () { return vm.auth.mode === "login" ? "Use your synchronized Active Directory email ID." : vm.auth.mode === "setup" && vm.auth.requiredSetup ? "Set a new password and recovery question before entering the portal." : "This anonymous step is protected by your stored security challenge."; };
      vm.authAction = function () { return vm.auth.mode === "setup" && vm.auth.requiredSetup ? "Save credentials" : { login: "Sign in", setup: "Activate account", reset: "Verify answer", complete: "Reset password" }[vm.auth.mode]; };
      vm.enterPreview = function () { clearSessionData(); vm.budgetSourcesLoaded = true; vm.session = { displayName: "Preview User", email: "cards.requestor@dfm.ae", initials: "PU", roles: ["Requestor", "Reviewer", "Approver", "Admin"] }; vm.demo = true; vm.roleUsers = previewRoleUsers(); updateNavigation(); vm.updateRoleView(); vm.updateVendorView(); vm.updateGlView(); prepareProjects(); vm.updateView(); redraw(); };
      vm.signOut = function () { vm.topbarMenuOpen = false; clearSessionData(); vm.session = null; vm.demo = true; resetLoginAuth(); sessionStorage.removeItem("dfmToken"); sessionStorage.removeItem("dfmSession"); delete $http.defaults.headers.common.Authorization; redraw(); };
      vm.toggleTopbarMenu = function () { vm.topbarMenuOpen = !vm.topbarMenuOpen; };
      vm.setTabFromTopbarMenu = function (tabId) { vm.topbarMenuOpen = false; vm.setTab(tabId); };
      vm.openProfileFromTopbarMenu = function () { vm.topbarMenuOpen = false; vm.openProfile(); };
      vm.handleTopbarMenuKeydown = function (event) {
        if (event.key !== "Escape" && event.key !== "Esc" && event.keyCode !== 27) return;
        vm.topbarMenuOpen = false;
        var toggle = document.getElementById("topbar-overflow-toggle");
        if (toggle) toggle.focus();
        event.preventDefault();
      };
      function normalizeAuthEmail(value) {
        return String(value || "").trim().replace(/[;,]+$/g, "").trim().toLowerCase();
      }
      vm.authenticate = function () {
        if (!validateRequiredFields(document.querySelector(".auth-panel"))) return;
        vm.auth.error = "";
        vm.auth.email = normalizeAuthEmail(vm.auth.email);
        if (!vm.auth.email || vm.auth.email.indexOf("@") < 1 || vm.auth.email.indexOf("@") === vm.auth.email.length - 1) { vm.auth.error = "Enter a valid email ID."; return; }
        var mode = vm.auth.mode;
        if (mode === "setup" || mode === "reset") {
          vm.auth.securityQuestionId = Number(vm.auth.securityQuestionId) || null;
          if (!vm.auth.securityQuestionId) { vm.auth.error = "Select a security question."; return; }
          if (!String(vm.auth.securityAnswer || "").trim()) { vm.auth.error = "Enter the security answer."; return; }
        }
        var route = vm.auth.mode === "login" ? "login" : vm.auth.mode === "setup" ? (vm.auth.requiredSetup ? "required-setup" : "first-time-setup") : vm.auth.mode === "reset" ? "reset/challenge" : "reset/complete";
        $http.post("api/auth/" + route, vm.auth).then(function (response) {
          if (mode === "login") {
            if (response.data.requiresPasswordSetup) {
              vm.auth.mode = "setup";
              vm.auth.password = "";
              vm.auth.requiredSetup = !!response.data.token;
              if (response.data.token) $http.defaults.headers.common.Authorization = "Bearer " + response.data.token;
              return;
            }
            saveRememberedLogin();
            applySession(response.data, response.data.token);
            rememberSession(response.data);
            updateNavigation();
            loadDashboard();
            loadUserDirectory();
            loadCurrencies(false);
            loadVendors(false);
            loadPlatforms(false);
            loadGlFunds(false);
            loadRoles(false);
          } else if (mode === "reset") { vm.auth.resetToken = response.data.resetToken; vm.auth.mode = "complete"; }
          else {
            var requiredSetup = mode === "setup" && vm.auth.requiredSetup;
            if (requiredSetup) delete $http.defaults.headers.common.Authorization;
            vm.auth = { mode: "login", email: vm.auth.email, rememberMe: vm.auth.rememberMe };
            notice(requiredSetup ? "Password and recovery question updated. Sign in with your new password." : mode === "complete" ? "Password reset. Sign in to continue." : "Password saved. Sign in to continue.");
          }
          redraw();
        }, function (response) { vm.auth.error = authResponseMessage(response, "Unable to complete this request."); });
      };
      function rememberedLoginEmail() {
        try { return localStorage.getItem("dfmRememberedEmail") || ""; }
        catch (ignore) { return ""; }
      }
      function rememberedLoginPassword() {
        try { return localStorage.getItem("dfmRememberedPassword") || ""; }
        catch (ignore) { return ""; }
      }
      function saveRememberedLogin() {
        try {
          if (vm.auth.rememberMe && vm.auth.email) {
            localStorage.setItem("dfmRememberedEmail", normalizeAuthEmail(vm.auth.email));
            localStorage.setItem("dfmRememberedPassword", vm.auth.password || "");
          } else {
            localStorage.removeItem("dfmRememberedEmail");
            localStorage.removeItem("dfmRememberedPassword");
          }
        } catch (ignore) { }
      }
      function resetLoginAuth() {
        var email = rememberedLoginEmail();
        vm.auth = { mode: "login", email: email, password: rememberedLoginPassword(), rememberMe: !!email };
      }
      function applySession(session, token) {
        vm.session = session || {};
        // Drop preview sample projects so their PETs/budget lines never merge into real projects with the same id.
        if (vm.demo) vm.projects = [];
        vm.demo = false;
        vm.session.roles = vm.session.roles || [];
        vm.session.initials = (vm.session.displayName || vm.session.email || "U").split(/\s+/).slice(0,2).map(function (part) { return part.charAt(0); }).join("").toUpperCase();
        if (token) {
          sessionStorage.setItem("dfmToken", token);
          $http.defaults.headers.common.Authorization = "Bearer " + token;
        }
      }
      function rememberSession(session) {
        try {
          var copy = angular.copy(session || {});
          delete copy.token;
          sessionStorage.setItem("dfmSession", angular.toJson(copy));
        } catch (ignore) { }
      }
      function restoreSession() {
        var token = sessionStorage.getItem("dfmToken");
        if (!token) return false;
        $http.defaults.headers.common.Authorization = "Bearer " + token;
        var loadedFromCache = false;
        try {
          var cached = angular.fromJson(sessionStorage.getItem("dfmSession") || "null");
          if (cached && cached.email) { loadedFromCache = true; applySession(cached, token); updateNavigation(); loadDashboard(); loadUserDirectory(); loadCurrencies(false); loadVendors(false); loadPlatforms(false); loadGlFunds(false); loadRoles(false); }
        } catch (ignore) { }
        $http.get("api/auth/session").then(function (response) {
          applySession(response.data, token);
          rememberSession(response.data);
          updateNavigation();
          if (loadedFromCache) vm.updateView(true);
          else { loadDashboard(); loadUserDirectory(); loadCurrencies(false); loadVendors(false); loadPlatforms(false); loadGlFunds(false); loadRoles(false); }
          redraw();
        }, function () { vm.signOut(); });
        return true;
      }
      vm.hasRole = function (role) {
        var roles = vm.session && vm.session.roles || [];
        return roles.some(function (item) {
          return String(item).toLowerCase() === role.toLowerCase() ||
            (role === "Requestor" && String(item).toLowerCase() === "master") ||
            (role === "Requestor" && String(item).toLowerCase() === "admin") ||
            (role === "Admin" && String(item).toLowerCase() === "master") ||
            (role === "Master" && String(item).toLowerCase() === "admin");
        });
      };
      vm.can = function (action) {
        return action === "request" ? vm.hasRole("Requestor") && !vm.isApproverOnly() : false;
      };
      vm.isApproverOnly = function () {
        return vm.hasRole("Approver") && !vm.hasRole("Reviewer") && !vm.hasRole("Admin") && !vm.hasRole("Master");
      };
      function updateNavigation() {
        var hasDelegatedTasks = (vm.delegators || []).length > 0;
        vm.navTabs = vm.tabs.filter(function (tab) { return !tab.roles || tab.roles.some(vm.hasRole) || (tab.id === "approvals" && hasDelegatedTasks); });
        if (!vm.navTabs.some(function (tab) { return tab.id === vm.tab; })) vm.tab = vm.navTabs.length ? vm.navTabs[0].id : "reports";
        saveBrowserNavigation(true);
      }
      function currentBrowserNavigation() {
        return {
          tab: vm.tab,
          reportSection: vm.reportSection,
          reportProjectPlatformFilter: vm.reportProjectPlatformFilter || "",
          approvalMonitorFilter: vm.approvalMonitorFilter || "",
          contractReportStatusFilter: vm.contractReportStatusFilter || "",
          selectedVendorKey: vm.tab === "reports" && vm.reportSection === "vendor" ? vm.selectedVendorKey || "" : "",
        };
      }
      function saveBrowserNavigation(replace) {
        var navigation = currentBrowserNavigation();
        var existing = window.history.state && window.history.state.dfmNavigation;
        if (!replace && existing && angular.equals(existing, navigation)) return;
        var state = { dfmNavigation: navigation };
        try {
          if (replace) window.history.replaceState(state, "", window.location.href);
          else window.history.pushState(state, "", window.location.href);
        } catch (ignore) { }
      }
      function applyBrowserNavigation(navigation) {
        if (!navigation) return;
        vm.tab = navigation.tab || "portfolio";
        vm.reportSection = vm.reportSections[navigation.reportSection] ? navigation.reportSection : "overview";
        vm.reportProjectPlatformFilter = navigation.reportProjectPlatformFilter || "";
        vm.approvalMonitorFilter = navigation.approvalMonitorFilter || "";
        vm.contractReportStatusFilter = navigation.contractReportStatusFilter || "";
        vm.selectedVendorKey = navigation.selectedVendorKey || "";
        vm.vendor360 = null;
      }
      function restoreBrowserNavigation(event) {
        var navigation = event.state && event.state.dfmNavigation;
        if (!navigation) return;
        $scope.$applyAsync(function () {
          applyBrowserNavigation(navigation);
          if (vm.tab === "reports") {
            if (vm.reportSection === "approval") vm.updateApprovalMonitorView();
            if (vm.reportSection === "contract-register") vm.updateContractRegisterView();
            if (vm.reportSection === "projects" || vm.reportSection === "platform-contracts" || vm.reportSection === "contract-register") vm.updateReportProjectView();
            if (vm.selectedVendorKey) { refreshVendor360(); vm.updateVendor360View(); }
          }
          vm.updateView(true);
          redraw();
        });
      }
      function initializeBrowserNavigation() {
        var navigation = window.history.state && window.history.state.dfmNavigation;
        if (navigation) applyBrowserNavigation(navigation);
        saveBrowserNavigation(true);
        window.addEventListener("popstate", restoreBrowserNavigation);
        $scope.$on("$destroy", function () { window.removeEventListener("popstate", restoreBrowserNavigation); });
      }
      function closeNavigationAfterSelection() {
        if (window.matchMedia && window.matchMedia("(max-width: 999px)").matches) vm.navOpen = false;
      }
      vm.setTab = function (tabId) {
        vm.tab = tabId;
        if (tabId === "reports") vm.reportSection = "overview";
        closeNavigationAfterSelection();
        saveBrowserNavigation(false);
        if (tabId === "currencies") loadCurrencies(true);
        if (tabId === "vendors") loadVendors(true);
        if (tabId === "platforms") loadPlatforms(true);
        if (tabId === "gl") loadGlFunds(true);
        if (tabId === "roles") loadRoles(true);
        vm.updateView(true);
        redraw();
      };
      vm.navigateReport = function (section, filter) {
        if (!vm.reportSections[section]) return;
        vm.tab = "reports";
        vm.reportSection = section;
        closeNavigationAfterSelection();
        if (section === "projects" && filter === "all") {
          vm.reportProjectSearch = "";
          vm.reportProjectStatusFilter = "";
          vm.reportProjectBudgetTypeFilter = "";
          vm.reportProjectPlatformFilter = "";
          vm.reportProjectDepartmentFilter = undefined;
          vm.reportProjectPage = 1;
        }
        if (section === "vendor") {
          vm.selectedVendorKey = "";
          vm.vendor360 = null;
        }
        if (section === "approval") {
          vm.approvalMonitorFilter = filter || "";
          vm.approvalMonitorSearch = "";
          vm.updateApprovalMonitorView();
          if (filter) scrollToReportElement("approval-monitor-list");
        }
        if (section === "contract-register") {
          vm.contractReportStatusFilter = filter || "";
          if (filter) vm.contractReportSearch = "";
          vm.updateContractRegisterView();
        }
        if (section === "projects" || section === "platform-contracts" || section === "contract-register") vm.updateReportProjectView();
        saveBrowserNavigation(false);
        redraw();
      };
      vm.money = function (value) {
        var amount = Number(value) || 0;
        var formatted = new Intl.NumberFormat("en-AE", {
          maximumFractionDigits: 2,
        }).format(Math.abs(amount));
        return "AED " + (amount < 0 ? "-" : "") + formatted;
      };
      vm.amount = function (value) {
        return new Intl.NumberFormat("en-AE", {
          maximumFractionDigits: 2,
        }).format(Number(value) || 0);
      };
      vm.projectDisplayId = function (project) { return project && vm.isOpexContract(project) && project.contractNumber ? project.contractNumber : project && project.jiraKey ? project.jiraKey : project.projectCode; };
      vm.opexContractType = "OPEX Contract";
      vm.isOpexContract = function (project) { return !!project && String(project.projectType || "").trim().toLowerCase() === vm.opexContractType.toLowerCase(); };
      vm.selectNonProjectOpexSource = function () {
        var source = (vm.budgets || []).filter(function (b) {
          return b.budgetType === "OPEX" && b.externalId === vm.form.opexReference;
        })[0];
        if (source && vm.form.budgetApprovedAed == null) vm.form.budgetApprovedAed = source.budget;
      };
      vm.selectedBudgetSource = function () {
        return (vm.budgets || []).filter(function (b) {
          return b.budgetSourceId === vm.form.budgetSourceId;
        })[0];
      };
      vm.setProjectSizingScore = function (criterion, level) {
        if (!vm.form) return;
        vm.form.projectSizingScores = vm.form.projectSizingScores || {};
        vm.form.projectSizingScores[criterion.key] = level.score;
        updateProjectSizeFromScores();
      };
      vm.projectSizingScore = function (criterion) {
        return vm.form && vm.form.projectSizingScores && Number(vm.form.projectSizingScores[criterion.key]) || 0;
      };
      vm.projectSizingComplete = function () {
        return !!vm.form && vm.projectSizingCriteria.every(function (criterion) { return vm.projectSizingScore(criterion) > 0; });
      };
      vm.projectSizingWeightedTotal = function () {
        if (!vm.form || !vm.form.projectSizingScores) return 0;
        return Math.round(vm.projectSizingCriteria.reduce(function (total, criterion) {
          return total + (Number(vm.form.projectSizingScores[criterion.key]) || 0) * criterion.weight / 100;
        }, 0) * 100) / 100;
      };
      function projectSizeFromScore(score) {
        if (score <= 0) return "";
        if (score <= 1.5) return "XS";
        if (score <= 2.3) return "S";
        if (score <= 3.5) return "M";
        if (score <= 4.1) return "L";
        return "XL";
      }
      function updateProjectSizeFromScores() {
        var size = projectSizeFromScore(vm.projectSizingWeightedTotal());
        if (size) vm.form.projectSize = size;
      }
      function projectSizingTotal(scores) {
        return Math.round(vm.projectSizingCriteria.reduce(function (total, criterion) {
          return total + (Number(scores && scores[criterion.key]) || 0) * criterion.weight / 100;
        }, 0) * 100) / 100;
      }
      function parseProjectSizingScores(value) {
        if (!value) return {};
        if (angular.isObject(value)) return angular.copy(value);
        try { return JSON.parse(value); }
        catch (ignore) {
          var parts = String(value || "").split(",");
          if (parts.length < 2) return {};
          var scores = {};
          parts.forEach(function (score, index) {
            var criterion = vm.projectSizingCriteria[index];
            var numericScore = Number(score) || 0;
            if (criterion && numericScore) scores[criterion.key] = numericScore;
          });
          return scores;
        }
      }
      function splitStoredProjectSize(value) {
        var parts = String(value || "").split("|");
        return { size: parts[0] || "", scores: parts[1] || "" };
      }
      function scoresFromStoredProjectSize(value) {
        var encoded = splitStoredProjectSize(value).scores;
        if (!encoded) return {};
        var scores = {};
        encoded.split(",").forEach(function (score, index) {
          var criterion = vm.projectSizingCriteria[index];
          var numericScore = Number(score) || 0;
          if (criterion && numericScore) scores[criterion.key] = numericScore;
        });
        return scores;
      }
      function storedProjectSizeValue() {
        var size = vm.form && vm.form.projectSize || "";
        var scores = vm.projectSizingCriteria.map(function (criterion) {
          return Number(vm.form && vm.form.projectSizingScores && vm.form.projectSizingScores[criterion.key]) || 0;
        });
        return scores.some(function (score) { return score > 0; }) ? size + "|" + scores.join(",") : size;
      }
      vm.projectSizingLabel = function (project) {
        var scores = parseProjectSizingScores(project && (project.projectSizingScores || project.ProjectSizingScores));
        if (!Object.keys(scores).length) scores = scoresFromStoredProjectSize(project && (project.projectSize || project.ProjectSize));
        var size = projectSizeFromScore(projectSizingTotal(scores)) || splitStoredProjectSize(project && (project.projectSize || project.ProjectSize)).size;
        return size || "Not supplied";
      };
      function projectSizingLevel(project, criterion) {
        if (!criterion) return null;
        var scores = parseProjectSizingScores(project && (project.projectSizingScores || project.ProjectSizingScores));
        if (!Object.keys(scores).length) scores = scoresFromStoredProjectSize(project && (project.projectSize || project.ProjectSize));
        var score = Number(scores[criterion.key]) || 0;
        return vm.projectSizingLevels.filter(function (level) { return level.score === score; })[0] || null;
      }
      vm.projectSizingSelectedLevel = function (project, criterion) {
        var level = projectSizingLevel(project, criterion);
        return level ? level.label + " (" + level.score + ")" : "Not selected";
      };
      vm.projectSizingSelectedText = function (project, criterion) {
        var level = projectSizingLevel(project, criterion);
        return level ? criterion[level.key] : "No saved value";
      };
      function normalizeProjectSizing(project) {
        if (!project) return project;
        var rawSize = project.projectSize || project.ProjectSize || "";
        var storedSize = splitStoredProjectSize(rawSize);
        project.projectSizingScores = parseProjectSizingScores(project.projectSizingScores || project.ProjectSizingScores);
        if (!Object.keys(project.projectSizingScores).length) project.projectSizingScores = scoresFromStoredProjectSize(rawSize);
        project.projectSize = projectSizeFromScore(projectSizingTotal(project.projectSizingScores)) || storedSize.size;
        return project;
      }
      function projectSizingPayload() {
        return JSON.stringify(vm.form && vm.form.projectSizingScores || {});
      }
      vm.decisionCapexEditable = function () {
        return vm.form && vm.form.decision === "Approve" && vm.modal && (vm.modal.stage === "review" || vm.modal.stage === "approve");
      };
      vm.pendingWithName = function (project) {
        if (project.status === "Pending Review") return project.accountableExecLead;
        if (project.status === "Pending Approval") return project.accountableExec;
        return "";
      };
      function sameName(a, b) {
        return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      }
      function sameEmail(a, b) {
        return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      }
      function sameStatus(a, b) {
        return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
      }
      function existingPetVendor(pet) {
        if (!pet) return "";
        if (pet.spendItems && pet.spendItems.length) return pet.spendItems[0].vendor || pet.spendItems[0].Vendor || "";
        if (pet.budgetLines && pet.budgetLines.length) return pet.budgetLines[0].vendor || pet.budgetLines[0].Vendor || "";
        return "";
      }
      vm.petVendor = existingPetVendor;
      function splitVendorNames(text) {
        var values = [];
        var value = String(text || "").trim();
        function addVendor(part) {
          var vendor = String(part || "").trim();
          if (vendor && values.map(function (item) { return item.toLowerCase(); }).indexOf(vendor.toLowerCase()) < 0) values.push(vendor);
        }
        addVendor(value);
        if (value.indexOf(",") >= 0) value.split(",").forEach(addVendor);
        return values;
      }
      vm.petVendorOptions = function (pet) {
        var values = [];
        function addVendor(text) {
          splitVendorNames(text).forEach(function (value) {
            if (values.map(function (v) { return v.toLowerCase(); }).indexOf(value.toLowerCase()) < 0) values.push(value);
          });
        }
        ((pet && pet.spendItems) || []).forEach(function (item) {
          addVendor(item.vendor || item.Vendor);
        });
        return values;
      };
      vm.activeVendorOptions = function () {
        var values = [];
        (vm.vendors || []).forEach(function (vendor) {
          var name = String(vendor && (vendor.name || vendor.Name) || "").trim();
          if (!name || vendor.isActive === false || vendor.IsActive === false) return;
          if (values.map(function (value) { return value.toLowerCase(); }).indexOf(name.toLowerCase()) < 0) values.push(name);
        });
        return values.sort(function (left, right) { return left.localeCompare(right); });
      };
      function spendItemValue(item, names) {
        for (var index = 0; index < names.length; index++) {
          var value = item && item[names[index]];
          if (value) return value;
        }
        return null;
      }
      function uniqueSpendValues(items, names) {
        var values = [];
        (items || []).forEach(function (item) {
          var value = spendItemValue(item, names);
          value = value === null || angular.isUndefined(value) ? "" : String(value).trim();
          if (value && values.map(function (v) { return v.toLowerCase(); }).indexOf(value.toLowerCase()) < 0) values.push(value);
        });
        return values;
      }
      function normalizeBudgetLineSourceIds(value) {
        var values = [];
        function add(value) {
          var id = parseInt(value, 10);
          if (id > 0 && values.indexOf(id) < 0) values.push(id);
        }
        if (angular.isArray(value)) value.forEach(add);
        else if (typeof value === "string") value.split(",").forEach(add);
        else add(value);
        return values;
      }
      function budgetLineSpendItemId(item) {
        return parseInt(item && (item.spendItemId || item.SpendItemId), 10) || 0;
      }
      function refreshBudgetLineSpendDetails() {
        var selectedIds = normalizeBudgetLineSourceIds(vm.form && (vm.form.sourceSpendItemIds || vm.form.SourceSpendItemIds || vm.form.spendItemIds || vm.form.SpendItemIds || vm.form.sourceSpendItemId || vm.form.SourceSpendItemId || vm.form.spendItemId || vm.form.SpendItemId));
        if (selectedIds.length > 1) selectedIds = selectedIds.slice(0, 1);
        var items = ((vm.selectedPet && vm.selectedPet.spendItems) || []).map(normalizeSpendItem);
        vm.budgetLineSelectedSpendItems = {};
        items.forEach(function (item) {
          var id = budgetLineSpendItemId(item);
          item.budgetLineSelected = selectedIds.indexOf(id) >= 0;
          item.budgetLineVendor = item.vendor || item.Vendor || item.budgetLineVendor || "";
          item.budgetLineMatches = budgetLinesForSpendItemId(id);
          if (item.budgetLineSelected) vm.budgetLineSelectedSpendItems[id] = true;
        });
        vm.form.sourceSpendItemIds = collectSelectedBudgetLineSpendItemIds(items);
        vm.budgetLineSpendDetails = items;
        refreshBudgetLineVendorOptions();
      }
      function collectSelectedBudgetLineSpendItemIds(items) {
        return (items || vm.budgetLineSpendDetails || []).filter(function (item) { return item.budgetLineSelected; }).map(budgetLineSpendItemId).filter(function (id) { return id > 0; });
      }
      function selectedBudgetLineSpendItems() {
        return (vm.budgetLineSpendDetails || []).filter(function (item) { return item.budgetLineSelected; });
      }
      function selectedBudgetLineSpendItem() {
        var selectedId = selectedBudgetLineSpendItemId();
        if (selectedId) return ((vm.budgetLineSpendDetails || []).concat((vm.selectedPet && vm.selectedPet.spendItems) || [])).filter(function (item) { return budgetLineSpendItemId(item) === selectedId; })[0] || null;
        return selectedBudgetLineSpendItems()[0] || null;
      }
      function selectedBudgetLineSpendItemId() {
        var sourceIds = normalizeBudgetLineSourceIds(vm.form && vm.form.sourceSpendItemIds);
        if (sourceIds.length) return sourceIds[0];
        return budgetLineSpendItemId(selectedBudgetLineSpendItems()[0]);
      }
      function budgetLineSpendItemVendor(item) {
        return String(item && (item.vendor || item.Vendor || item.budgetLineVendor) || "").trim();
      }
      function splitBudgetLineVendorParts(text) {
        var values = [];
        String(text || "").split(",").forEach(function (part) {
          var vendor = String(part || "").trim();
          if (vendor && values.map(function (value) { return value.toLowerCase(); }).indexOf(vendor.toLowerCase()) < 0) values.push(vendor);
        });
        return values;
      }
      function budgetLineVendorChoices(item) {
        var vendors = splitBudgetLineVendorParts(budgetLineSpendItemVendor(item));
        var choices = [];
        function addChoices(start, selected, size) {
          if (selected.length === size) { choices.push(selected.join(", ")); return; }
          for (var index = start; index < vendors.length; index++) addChoices(index + 1, selected.concat(vendors[index]), size);
        }
        for (var length = 1; length <= vendors.length; length++) addChoices(0, [], length);
        return choices;
      }
      function refreshBudgetLineVendorOptions() {
        vm.budgetLineVendorOptions = budgetLineVendorChoices(selectedBudgetLineSpendItem());
        return vm.budgetLineVendorOptions;
      }
      function selectedBudgetLineSpendItemFinalAed() {
        return spendItemApprovedAmount(selectedBudgetLineSpendItem());
      }
      function budgetLinesForSpendItemId(selectedId) {
        if (!selectedId) return [];
        return ((vm.selectedPet && vm.selectedPet.budgetLines) || []).filter(function (line) {
          return normalizeBudgetLineSourceIds(line.sourceSpendItemIds || line.SourceSpendItemIds || line.spendItemIds || line.SpendItemIds || line.sourceSpendItemId || line.SourceSpendItemId || line.spendItemId || line.SpendItemId).indexOf(selectedId) >= 0;
        });
      }
      vm.selectedPetLineBudgetLines = function () {
        var selectedId = selectedBudgetLineSpendItemId();
        return budgetLinesForSpendItemId(selectedId);
      };
      function applySelectedBudgetLineVendor() {
        var options = refreshBudgetLineVendorOptions();
        vm.form.vendor = options.length ? options[options.length - 1] : "";
      }
      function budgetLineDocumentType(key) {
        return vm.budgetLineDocumentTypes.filter(function (type) { return type.key === key; })[0];
      }
      function budgetLineDocumentEntityTypes() {
        return vm.budgetLineDocumentTypes.map(function (type) { return type.entityType.toLowerCase(); });
      }
      function budgetLineDocuments(line, key) {
        var type = budgetLineDocumentType(key);
        if (!line || !type) return [];
        return (line.attachments || []).filter(function (attachment) { return String(attachment.entityType || "").toLowerCase() === type.entityType.toLowerCase(); });
      }
      vm.budgetLineDocuments = budgetLineDocuments;
      vm.budgetLineHasDocuments = function (line) { return !!(line && line.attachments && line.attachments.length); };
      vm.setBudgetLineDocumentFile = function (key, file) {
        if (file && !validateUploadFileSize(file)) file = null;
        vm.budgetLineDocumentFiles = vm.budgetLineDocumentFiles || {};
        vm.budgetLineDocumentFiles[key] = file || null;
        redraw();
      };
      vm.invoiceDocuments = function (invoice) {
        return (invoice && invoice.attachments) || [];
      };
      vm.setInvoiceDocumentFile = function (file) {
        if (file && !validateUploadFileSize(file)) file = null;
        vm.invoiceDocumentFile = file || null;
        redraw();
      };
      function setBudgetLineDate(field, items, names) {
        var value = spendItemValue((items || []).filter(function (item) { return spendItemValue(item, names); })[0], names);
        vm.form[field] = value ? new Date(value) : null;
      }
      function budgetLineApprovedPetAmount(pet) {
        if (selectedBudgetLineSpendItemId()) return selectedBudgetLineSpendItemFinalAed();
        if (pet && pet.spendItems && pet.spendItems.length) return 0;
        return vm.petFinalAed(pet);
      }
      vm.budgetLineApprovedPetAmount = function () {
        return budgetLineApprovedPetAmount(vm.selectedPet);
      };
      vm.budgetLineHasSelectedPetLine = function () {
        return !vm.budgetLineSpendDetails.length || !!selectedBudgetLineSpendItemId();
      };
      function budgetLineAllocatedAmount(pet, excludeBudgetLineId) {
        var selectedId = selectedBudgetLineSpendItemId();
        var lines = selectedId ? budgetLinesForSpendItemId(selectedId) : ((pet && pet.budgetLines) || []);
        return lines.reduce(function (total, line) {
          if (excludeBudgetLineId && String(line.budgetLineId) === String(excludeBudgetLineId)) return total;
          return total + parseNumericInput(line.cost);
        }, 0);
      }
      function budgetLineAvailablePetAmount(pet, excludeBudgetLineId) {
        return Math.max(budgetLineApprovedPetAmount(pet) - budgetLineAllocatedAmount(pet, excludeBudgetLineId), 0);
      }
      vm.budgetLineAvailablePetAmount = function (excludeBudgetLineId) {
        return budgetLineAvailablePetAmount(vm.selectedPet, excludeBudgetLineId);
      };
      function defaultBudgetLineCost() {
        if (vm.budgetLineSpendDetails.length && !selectedBudgetLineSpendItemId()) return "";
        if (selectedBudgetLineSpendItemId()) return Math.round(selectedBudgetLineSpendItemFinalAed() * 100) / 100;
        return Math.round(budgetLineAvailablePetAmount(vm.selectedPet, vm.form && vm.form.budgetLineId) * 100) / 100;
      }
      function applyBudgetLinePetValues() {
        if (!vm.form) return;
        refreshBudgetLineSpendDetails();
        if (vm.form.budgetLineId) {
          return;
        }
        vm.form.cost = defaultBudgetLineCost();
        vm.form.justification = "";
        vm.form.glNumber = "";
        vm.form.camId = "";
        vm.form.camStatus = "Raised to Vendor";
        vm.form.camComments = "";
        vm.form.lpoRequest = "";
        vm.form.lpoComments = "";
        vm.form.camCreatedDate = null;
        vm.form.camApprovedDate = null;
        vm.form.lpoIssueDate = null;
        vm.form.currency = "AED";
        applySelectedBudgetLineVendor();
        var items = selectedBudgetLineSpendItems();
        var currencies = uniqueSpendValues(items, ["currency", "Currency"]);
        if (currencies.length === 1) vm.form.currency = currencies[0];
        var descriptions = uniqueSpendValues(items, ["description", "Description"]);
        if (descriptions.length) vm.form.justification = descriptions.join(" | ");
        var glNumbers = uniqueSpendValues(items, ["glNumber", "GlNumber", "GLNumber"]);
        if (glNumbers.length) vm.form.glNumber = glNumbers.join(" | ");
        var camIds = uniqueSpendValues(items, ["camId", "CamId", "CAMId"]);
        if (camIds.length) vm.form.camId = camIds[0];
        var statuses = uniqueSpendValues(items, ["camStatus", "CamStatus", "status", "Status"]);
        if (statuses.length) vm.form.camStatus = statuses[0];
        var camComments = uniqueSpendValues(items, ["camComments", "CamComments"]);
        if (camComments.length) vm.form.camComments = camComments.join(" | ");
        var lpoRequests = uniqueSpendValues(items, ["lpoRequest", "LpoRequest", "lpoNumber", "LpoNumber"]);
        if (lpoRequests.length) vm.form.lpoRequest = lpoRequests[0];
        var lpoComments = uniqueSpendValues(items, ["lpoComments", "LpoComments"]);
        if (lpoComments.length) vm.form.lpoComments = lpoComments.join(" | ");
        setBudgetLineDate("camCreatedDate", items, ["camCreatedDate", "CamCreatedDate"]);
        setBudgetLineDate("camApprovedDate", items, ["camApprovedDate", "CamApprovedDate"]);
        setBudgetLineDate("lpoIssueDate", items, ["lpoIssueDate", "LpoIssueDate"]);
      }
      vm.onBudgetLineSpendSelectionChange = function (selectedItem) {
        (vm.budgetLineSpendDetails || []).forEach(function (item) {
          if (item !== selectedItem) item.budgetLineSelected = false;
        });
        vm.form.showBudgetLineSelectionError = false;
        vm.form.sourceSpendItemIds = collectSelectedBudgetLineSpendItemIds();
        if (selectedItem && selectedItem.budgetLineSelected) vm.form.cost = defaultBudgetLineCost();
        else if (!vm.form.sourceSpendItemIds.length && vm.budgetLineSpendDetails.length) vm.form.cost = "";
        applySelectedBudgetLineVendor();
        applyBudgetLinePetValues();
      };
      vm.onBudgetLineGridVendorChange = function (item) {
        if (item && item.budgetLineSelected) applySelectedBudgetLineVendor();
      };
      function validateBudgetLineVendorSelection() {
        var items = selectedBudgetLineSpendItems();
        vm.form.showBudgetLineSelectionError = vm.budgetLineSpendDetails.length > 0 && items.length !== 1;
        if (vm.form.showBudgetLineSelectionError) return false;
        vm.form.vendor = String(vm.form.vendor || "").trim();
        if (!vm.form.vendor) { noticeError("Vendor Name is required."); return false; }
        var allowedVendors = refreshBudgetLineVendorOptions();
        if (allowedVendors.length) {
          var allowedParts = splitBudgetLineVendorParts(budgetLineSpendItemVendor(selectedBudgetLineSpendItem()));
          var selectedParts = splitBudgetLineVendorParts(vm.form.vendor);
          var allowedKeys = allowedParts.map(function (vendor) { return vendor.toLowerCase(); });
          var isAllowedSubset = selectedParts.length > 0 && selectedParts.every(function (vendor) { return allowedKeys.indexOf(vendor.toLowerCase()) >= 0; });
          if (!isAllowedSubset) { noticeError("Select Vendor Name from the selected PET line."); return false; }
        }
        return true;
      }
      vm.petSpendField = function (pet, field) {
        var values = [];
        ((pet && pet.spendItems) || []).forEach(function (item) {
          var value = item[field];
          if (value && values.indexOf(value) < 0) values.push(value);
        });
        return values.join(" | ") || "Not supplied";
      };
      // Login is by email, but JIRA only records the reviewer/approver's display name against
      // the project (AccountableExecLead/AccountableExec) - so match on Users.DisplayName, not email.
      vm.isReviewerFor = function (project) { return sameName(vm.session && vm.session.displayName, project.accountableExecLead); };
      vm.isApproverFor = function (project) { return sameName(vm.session && vm.session.displayName, project.accountableExec); };
      vm.isReviewerForPet = function (project, pet) { return sameEmail(vm.session && vm.session.email, pet && pet.reviewerEmail) || vm.isReviewerFor(project) || !!delegatorFor(project, pet, true); };
      vm.isApproverForPet = function (project, pet) { return sameEmail(vm.session && vm.session.email, pet && pet.approverEmail) || vm.isApproverFor(project) || !!delegatorFor(project, pet, false); };
      // Mirrors the server: a delegate covers items assigned to an active delegator who holds the stage role.
      function delegatorFor(project, pet, review) {
        if (!project || !pet) return null;
        var assignedEmail = review ? pet.reviewerEmail : pet.approverEmail;
        var assignedName = review ? project.accountableExecLead : project.accountableExec;
        return (vm.delegators || []).filter(function (d) {
          return (review ? d.canReview : d.canApprove) && (assignedEmail ? sameEmail(d.email, assignedEmail) : sameName(d.displayName, assignedName));
        })[0] || null;
      }
      vm.delegatedFrom = function (project, pet, stage) {
        if (!project || !pet) return "";
        var review = stage ? stage === "review" : pet.status === "Pending Review";
        var direct = review
          ? sameEmail(vm.session && vm.session.email, pet.reviewerEmail) || vm.isReviewerFor(project)
          : sameEmail(vm.session && vm.session.email, pet.approverEmail) || vm.isApproverFor(project);
        if (direct) return "";
        var delegator = delegatorFor(project, pet, review);
        return delegator ? (delegator.displayName || delegator.email) : "";
      };
      vm.setUploadFile = function (file) {
        if (file && !validateUploadFileSize(file)) { vm.uploadFile = null; vm.uploadFiles = []; redraw(); return; }
        vm.uploadFile = file;
        vm.uploadFiles = file ? [file] : [];
        if (vm.modal && vm.modal.type === "pet") { redraw(); return; }
        vm.uploadPreview = [];
        vm.petUploadTotal = 0;
        if (!file || !vm.modal || vm.modal.type !== "upload" || vm.modal.kind !== "pet") { redraw(); return; }
        var projectId = vm.form.item && vm.form.item.projectId;
        if (!projectId) { noticeError("Unable to determine which project should receive these PET rows."); return; }
        var formData = new FormData();
        formData.append("file", file);
        $http.post("api/portfolio/bulk/pet/" + projectId + "/preview", formData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } }).then(function (response) {
          vm.uploadPreview = preparePetUploadRows(response.data.rows || []);
          recalculatePetUploadTotal();
          redraw();
        }, function (response) {
          noticeError(responseMessage(response, "Unable to read PET upload file."));
          redraw();
        });
      };
      vm.setUploadFiles = function (files) {
        var selectedFiles = Array.prototype.slice.call(files || []);
        if (!validateUploadFiles(selectedFiles)) { vm.uploadFiles = []; vm.uploadFile = null; redraw(); return; }
        vm.uploadFiles = selectedFiles;
        vm.uploadFile = vm.uploadFiles[0] || null;
        redraw();
      };
      vm.setNonProjectSupportingFile = function (file) {
        if (file && !validateUploadFileSize(file)) { vm.nonProjectSupportingFile = null; redraw(); return; }
        vm.nonProjectSupportingFile = file || null;
        redraw();
      };
      vm.importPetLines = function (file) {
        vm.petLineUploadFile = file;
        if (!file || !vm.selectedProject) { redraw(); return; }
        var formData = new FormData();
        formData.append("file", file);
        $http.post("api/portfolio/bulk/pet/" + vm.selectedProject.projectId + "/preview", formData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } }).then(function (response) {
          var rows = preparePetUploadRows(response.data.rows || []);
          vm.uploadPreview = (vm.uploadPreview || []).concat(rows);
          vm.recalculateUploadPreview();
          notice(rows.length + " PET line row(s) imported for editing.");
          redraw();
        }, function (response) {
          noticeError(responseMessage(response, "Unable to import the PET Excel file."));
          redraw();
        });
      };
      vm.addPetUploadRow = function () {
        vm.openPetUploadRow();
      };
      vm.openPetUploadRow = function (row) {
        vm.petVendorDropdownOpen = false;
        vm.petRowEditor = {
          original: row || null,
          row: preparePetUploadRow(row ? angular.copy(row) : {}, !row),
          isEdit: !!row,
        };
        if (!row) {
          assignUniquePetReference(vm.petRowEditor.row);
          vm.petRowEditor.row.serialNo = (vm.uploadPreview || []).length + 1;
        }
        calculatePetUploadRow(vm.petRowEditor.row, false);
        redraw();
      };
      vm.closePetUploadRow = function () {
        vm.petVendorDropdownOpen = false;
        vm.petRowEditor = null;
        redraw();
      };
      vm.openPetVendorDropdown = function () {
        vm.petVendorDropdownOpen = true;
        vm.petVendorActiveIndex = -1;
      };
      vm.closePetVendorDropdown = function () {
        vm.petVendorDropdownOpen = false;
        vm.petVendorActiveIndex = -1;
      };
      vm.filterPetVendorDropdown = function () {
        vm.petVendorActiveIndex = -1;
      };
      vm.petVendorDropdownOptions = function () {
        var query = String(vm.petRowEditor && vm.petRowEditor.row.vendor || "").trim().toLowerCase();
        return vm.activeVendorOptions().filter(function (vendorName) { return vendorName.toLowerCase().indexOf(query) >= 0; });
      };
      vm.handlePetVendorKeydown = function (event) {
        if (event.key === "Escape") {
          vm.closePetVendorDropdown();
          return;
        }
        var options = vm.petVendorDropdownOptions();
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          if (!vm.petVendorDropdownOpen) vm.openPetVendorDropdown();
          if (options.length) {
            var direction = event.key === "ArrowDown" ? 1 : -1;
            var current = Number(vm.petVendorActiveIndex);
            vm.petVendorActiveIndex = current < 0
              ? (direction > 0 ? 0 : options.length - 1)
              : (current + direction + options.length) % options.length;
          }
          event.preventDefault();
        } else if (event.key === "Enter" && vm.petVendorDropdownOpen && vm.petVendorActiveIndex >= 0 && options[vm.petVendorActiveIndex]) {
          event.preventDefault();
          vm.selectPetVendor(options[vm.petVendorActiveIndex]);
        }
      };
      vm.selectPetVendor = function (vendorName) {
        if (!vm.petRowEditor) return;
        vm.petRowEditor.row.vendor = vendorName;
        vm.petVendorDropdownOpen = false;
        vm.petVendorActiveIndex = -1;
      };
      vm.recalculatePetRowEditor = function (deriveForeignAmount) {
        if (!vm.petRowEditor) return;
        calculatePetUploadRow(vm.petRowEditor.row, deriveForeignAmount);
        redraw();
      };
      vm.submitPetUploadRow = function () {
        if (!vm.petRowEditor) return;
        var editor = document.querySelector(".pet-row-dialog .pet-row-card");
        if (editor && !validateRequiredFields(editor)) return;
        var row = vm.petRowEditor.row;
        assignUniquePetReference(row, vm.petRowEditor.original);
        assignUniqueLineId(row, vm.petRowEditor.original);
        if (!validatePetUploadRow(row, "popup", true, vm.petRowEditor.original)) return;
        if (vm.petRowEditor.original) angular.extend(vm.petRowEditor.original, row);
        else {
          vm.uploadPreview = vm.uploadPreview || [];
          vm.uploadPreview.push(row);
        }
        vm.petRowEditor = null;
        vm.recalculateUploadPreview();
        redraw();
      };
      vm.removePetUploadRow = function (row) {
        vm.uploadPreview = (vm.uploadPreview || []).filter(function (item) { return item !== row; });
        vm.recalculateUploadPreview();
        redraw();
      };
      vm.recalculatePetUploadRow = function (row, deriveForeignAmount) {
        calculatePetUploadRow(row, deriveForeignAmount);
        vm.recalculateUploadPreview();
      };
      vm.recalculateUploadPreview = function () {
        var sum = 0;
        assignPetLineSerialNumbers();
        (vm.uploadPreview || []).forEach(function (row) { calculatePetUploadRow(row, false); sum += parseNumericInput(row.finalAed); });
        vm.petUploadTotal = Math.round(sum * 100) / 100;
        vm.form.requestedAmount = Math.round(sum * 100) / 100;
      };
      function assignPetLineSerialNumbers() {
        (vm.uploadPreview || []).forEach(function (row, index) {
          row.serialNo = index + 1;
        });
      }
      function petReferenceExists(reference, excludeRow, extraRows) {
        var normalized = String(reference || "").trim().toLowerCase();
        if (!normalized) return false;
        var rows = (vm.uploadPreview || []).concat(extraRows || []);
        return rows.some(function (row) { return row !== excludeRow && String(row.petReference || "").trim().toLowerCase() === normalized; });
      }
      function normalizeSpendItem(item) {
        if (!item) return item;
        item.serialNo = item.serialNo || item.srNo || item.SrNo || item.SerialNo || item.serialNumber || item.SerialNumber || "";
        if (item.lineDate && !angular.isDate(item.lineDate)) item.lineDate = new Date(item.lineDate);
        return item;
      }
      function generatedPetReference(excludeRow, extraRows) {
        var year = new Date().getFullYear();
        var reference;
        do {
          vm.petReferenceSequence = (vm.petReferenceSequence || 0) + 1;
          reference = "PET-" + year + "-" + String(Date.now()).slice(-5) + "-" + ("00" + vm.petReferenceSequence).slice(-3);
        } while (petReferenceExists(reference, excludeRow, extraRows));
        return reference;
      }
      function lineIdExists(lineId, excludeRow, extraRows) {
        var normalized = String(lineId || "").trim().toLowerCase();
        if (!normalized) return false;
        var rows = (vm.uploadPreview || []).concat(vm.selectedPet && vm.selectedPet.spendItems || [], extraRows || []);
        return rows.some(function (row) { return row !== excludeRow && String(row.lineId || row.LineId || "").trim().toLowerCase() === normalized; });
      }
      function generatedLineId(excludeRow, extraRows) {
        var lineId;
        do {
          vm.petLineIdSequence = (vm.petLineIdSequence || 0) + 1;
          lineId = "LINE-" + String(Date.now()).slice(-8) + "-" + ("000" + vm.petLineIdSequence).slice(-4);
        } while (lineIdExists(lineId, excludeRow, extraRows));
        return lineId;
      }
      function assignUniqueLineId(row, excludeRow, extraRows, forceNew) {
        if (!row) return;
        var current = String(row.lineId || row.LineId || "").trim();
        if (!forceNew && current && !lineIdExists(current, excludeRow || row, extraRows)) {
          row.lineId = current;
          return;
        }
        row.lineId = generatedLineId(excludeRow || row, extraRows);
      }
      function ensurePetReferenceNo() {
        vm.form = vm.form || {};
        var reference = String(vm.form.code || "").trim();
        if (!reference) {
          reference = generatedPetReference();
          vm.form.code = reference;
        }
        return reference;
      }
      function assignUniquePetReference(row) {
        row.petReference = ensurePetReferenceNo();
      }
      function petProjectExpenseHead(project) {
        return String(project && (project.budgetType || project.BudgetType) || vm.form && vm.form.budgetType || "").toUpperCase();
      }
      vm.petProjectExpenseHead = function (project) {
        return petProjectExpenseHead(project || vm.selectedProject || (vm.form && vm.form.item)) || "Not supplied";
      };
      function applyPetProjectDefaults(row, project) {
        var head = petProjectExpenseHead(project || vm.selectedProject || (vm.form && vm.form.item));
        if (head) row.head = head;
        return row;
      }
      function preparePetUploadRows(rows) {
        var preparedRows = [];
        (rows || []).forEach(function (row) {
          var prepared = preparePetUploadRow(row, false);
          if (!hasPetUploadData(prepared)) return;
          assignUniquePetReference(prepared);
          assignUniqueLineId(prepared, null, preparedRows, true);
          preparedRows.push(prepared);
        });
        preparedRows.forEach(function (row, index) { row.serialNo = index + 1; });
        return preparedRows;
      }
      function preparePetUploadRow(row, generateReference) {
        var project = vm.form.item || vm.selectedProject || {};
        var prepared = angular.extend({ projectId: vm.projectDisplayId(project), petReference: ensurePetReferenceNo(), serialNo: "", lineDate: null, lineId: "", department: null, currency: "AED", head: "", topic: "", vendor: "", description: "", costType: null, unitType: null, units: 1, unitPrice: 0, foreignAmount: 0, exchangeRate: 1, aedAmount: 0, contingencyPercent: 0, finalAed: 0, yearlyRecurrence: null, glNumber: "" }, normalizeSpendItem(row || {}));
        prepared.petReference = ensurePetReferenceNo();
        if (prepared.lineDate && !angular.isDate(prepared.lineDate)) prepared.lineDate = new Date(prepared.lineDate);
        applyPetProjectDefaults(prepared, project);
        prepared.department = normalizeDepartmentOption(prepared.department);
        if (!prepared.department) prepared.department = null;
        prepared.unitType = normalizeOption(prepared.unitType, vm.unitTypeOptions);
        if (!validOption(prepared.unitType, vm.unitTypeOptions)) prepared.unitType = null;
        prepared.costType = normalizeOption(prepared.costType, vm.costTypeOptions);
        if (!validOption(prepared.costType, vm.costTypeOptions)) prepared.costType = null;
        if (!validOption(prepared.yearlyRecurrence, vm.yearlyRecurrenceOptions)) prepared.yearlyRecurrence = null;
        if (!prepared.lineId) assignUniqueLineId(prepared, row);
        if (!prepared.projectId) prepared.projectId = vm.projectDisplayId(project);
        if (prepared.spendItemId && prepared.unitPrice) {
          if ((prepared.currency || "AED").toUpperCase() === "AED") prepared.aedAmount = prepared.unitPrice;
          else prepared.foreignAmount = prepared.unitPrice;
        }
        if (generateReference) assignUniquePetReference(prepared);
        calculatePetUploadRow(prepared, !prepared.foreignAmount && !prepared.aedAmount);
        return prepared;
      }
      function validateNumericInput(value, label, allowBlank) {
        if (blankNumericInput(value)) {
          if (allowBlank) return true;
          noticeError(label + " is required.");
          return false;
        }
        if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(String(value).replace(/,/g, "").trim())) return true;
        noticeError(label + " must be a numeric value.");
        return false;
      }
      function validOption(value, options) {
        var key = optionKey(value);
        return options.some(function (option) { return optionKey(option) === key; });
      }
      function normalizeOption(value, options) {
        var key = optionKey(value);
        return options.filter(function (option) { return optionKey(option) === key; })[0] || value;
      }
      function normalizeDepartmentOption(value) {
        var department = normalizeOption(value, vm.departmentOptions);
        var text = String(department || "").trim();
        if (!text) return "";
        if (!validOption(text, vm.departmentOptions)) vm.departmentOptions.push(text);
        return normalizeOption(text, vm.departmentOptions);
      }
      function optionKey(value) {
        var key = String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        return key === "eal" || key === "eais" ? "eai" : key;
      }
      vm.departmentDisplayName = function (value) {
        var text = String(value || "").trim();
        return optionKey(text) === "eai" ? "EAIS" : text;
      };
      function projectPlatform(project) {
        if (!project || !project.platformId) return null;
        return (vm.platforms || []).filter(function (platform) { return String(platform.platformId) === String(project.platformId); })[0] || null;
      }
      vm.projectPlatformName = function (project) {
        var platform = projectPlatform(project);
        return platform && platform.name || project && project.platformName || "Not assigned";
      };
      vm.projectPlatformDepartment = function (project) {
        var platform = projectPlatform(project);
        return vm.departmentDisplayName(platform && platform.department || project && project.platformDepartment || "");
      };
      function projectDepartments(project) {
        var departments = [];
        var projectDepartment = vm.departmentDisplayName(project && project.department);
        var platformDepartment = vm.projectPlatformDepartment(project);
        if (projectDepartment) departments.push(projectDepartment);
        if (platformDepartment) departments.push(platformDepartment);
        ((project && project.pets) || []).forEach(function (pet) {
          (pet.spendItems || []).forEach(function (item) {
            var department = vm.departmentDisplayName(item.department);
            if (department && departments.indexOf(department) < 0) departments.push(department);
          });
        });
        (vm.vendorInvoiceSource || []).forEach(function (invoice) {
          if (String(invoice.projectId) !== String(project && project.projectId)) return;
          var department = vm.departmentDisplayName(invoice.department) || "Not supplied";
          if (departments.indexOf(department) < 0) departments.push(department);
        });
        return departments;
      }
      function projectMatchesDepartment(project, department) {
        return !department || projectDepartments(project).indexOf(department) >= 0;
      }
      function reportDepartmentOptions() {
        var options = [];
        (vm.departmentOptions || []).forEach(function (department) {
          var label = vm.departmentDisplayName(department);
          if (label && options.indexOf(label) < 0) options.push(label);
        });
        (vm.platforms || []).forEach(function (platform) {
          var label = vm.departmentDisplayName(platform.department);
          if (label && options.indexOf(label) < 0) options.push(label);
        });
        (vm.vendorInvoiceSource || []).forEach(function (invoice) {
          var label = vm.departmentDisplayName(invoice.department) || "Not supplied";
          if (options.indexOf(label) < 0) options.push(label);
        });
        (vm.projects || []).forEach(function (project) {
          projectDepartments(project).forEach(function (label) { if (label && options.indexOf(label) < 0) options.push(label); });
        });
        return options.sort(function (a, b) { return a.localeCompare(b); });
      }
      function petUploadRowError(rowLabel, fieldKey, message) {
        if (rowLabel === "popup") {
          var editor = document.querySelector(".pet-row-dialog .pet-row-card");
          var control = editor && editor.querySelector('[ng-model="vm.petRowEditor.row.' + fieldKey + '"]');
          if (control) {
            setRequiredFieldError(control, editor, message);
            if (control.focus) control.focus();
            return false;
          }
        }
        var rowMatch = /^row\s+(\d+)$/i.exec(String(rowLabel || ""));
        if (rowMatch) {
          var rowIndex = Number(rowMatch[1]) - 1;
          var controls = document.querySelectorAll('.modal .pet-upload-grid [ng-model="row.' + fieldKey + '"], .modal .decision-lines-table [ng-model="row.' + fieldKey + '"]');
          var rowControl = controls[rowIndex];
          var form = document.querySelector(".modal form");
          if (rowControl && form) {
            setRequiredFieldError(rowControl, form, message);
            if (rowControl.focus) rowControl.focus();
            return false;
          }
        }
        noticeError(message);
        return false;
      }
      function validatePetRequiredDropdowns(row, rowLabel) {
        if (!validOption(row && row.department, vm.departmentOptions)) return petUploadRowError(rowLabel, "department", "Select Department.");
        if (!validOption(row && row.unitType, vm.unitTypeOptions)) return petUploadRowError(rowLabel, "unitType", "Select Unit Type.");
        if (!validOption(row && row.costType, vm.costTypeOptions)) return petUploadRowError(rowLabel, "costType", "Select Cost Type.");
        row.department = normalizeDepartmentOption(row.department);
        row.unitType = normalizeOption(row.unitType, vm.unitTypeOptions);
        row.costType = normalizeOption(row.costType, vm.costTypeOptions);
        row.yearlyRecurrence = validOption(row.yearlyRecurrence, vm.yearlyRecurrenceOptions) ? parseNumericInput(row.yearlyRecurrence) : null;
        return true;
      }
      function validatePetUploadNumericField(row, rowLabel, fieldKey, label, allowBlank) {
        if (rowLabel !== "popup") return validateNumericInput(row[fieldKey], label + " on " + rowLabel, allowBlank);
        if (blankNumericInput(row[fieldKey])) {
          return allowBlank || petUploadRowError(rowLabel, fieldKey, label + " is required.");
        }
        if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(String(row[fieldKey]).replace(/,/g, "").trim())) return true;
        return petUploadRowError(rowLabel, fieldKey, label + " must be a numeric value.");
      }
      function calculatePetUploadRow(row, deriveForeignAmount) {
        row.currency = (row.currency || "AED").toUpperCase();
        var units = parseNumericInput(row.units);
        var unitPrice = parseNumericInput(row.unitPrice);
        var lineAmount = Math.round(units * unitPrice * 100) / 100;
        var rate = currencyRateToLocal(row.currency, row.exchangeRate);
        var localAmount = Math.round(lineAmount * rate * 100) / 100;
        row.exchangeRate = rate;
        row.foreignAmount = lineAmount || "";
        row.aedAmount = localAmount || "";
        row.finalAed = Math.round(localAmount * (1 + parseNumericInput(row.contingencyPercent) / 100) * 100) / 100;
      }
      function recalculatePetUploadTotal() {
        var total = 0;
        (vm.uploadPreview || []).forEach(function (row) { total += parseNumericInput(row.finalAed); });
        vm.petUploadTotal = Math.round(total * 100) / 100;
      }
      function validatePetUploadRow(row, rowLabel, requirePetReference, excludeRow) {
        applyPetProjectDefaults(row);
        assignUniquePetReference(row);
        calculatePetUploadRow(row, false);
        if (requirePetReference && !String(row.petReference || "").trim()) { noticeError("PET Reference No is required on " + rowLabel + "."); return false; }
        if (!String(row.vendor || "").trim()) return petUploadRowError(rowLabel, "vendor", "Vendor is required.");
        if (!validatePetRequiredDropdowns(row, rowLabel)) return false;
        if (!validatePetUploadNumericField(row, rowLabel, "units", "Units", false)) return false;
        if (!validatePetUploadNumericField(row, rowLabel, "unitPrice", "Unit Price", false)) return false;
        if (!validatePetUploadNumericField(row, rowLabel, "foreignAmount", "Amt. FCY", true)) return false;
        if (!validatePetUploadNumericField(row, rowLabel, "aedAmount", "Amt. LCY", true)) return false;
        if (!validatePetUploadNumericField(row, rowLabel, "contingencyPercent", "Contingency %", true)) return false;
        if (!(parseNumericInput(row.unitPrice) > 0)) return petUploadRowError(rowLabel, "unitPrice", "Unit Price must be greater than zero.");
        return true;
      }
      function hasPetUploadData(row) {
        return !!String(row && (row.topic || row.vendor || row.description || row.glNumber) || "").trim() || parseNumericInput(row && row.unitPrice) > 0 || parseNumericInput(row && row.foreignAmount) > 0 || parseNumericInput(row && row.aedAmount) > 0 || parseNumericInput(row && row.finalAed) > 0;
      }
      function removeBlankPetUploadRows() {
        vm.uploadPreview = (vm.uploadPreview || []).filter(hasPetUploadData);
        vm.uploadPreview.forEach(function (row, index) { row.serialNo = index + 1; });
      }
      function validatePetUploadRows(requirePetReference) {
        removeBlankPetUploadRows();
        if (!(vm.uploadPreview || []).length) {
          if (vm.form) vm.form.showPetUploadRowsError = true;
          return false;
        }
        if (vm.form) vm.form.showPetUploadRowsError = false;
        for (var rowIndex = 0; rowIndex < vm.uploadPreview.length; rowIndex++) {
          var row = vm.uploadPreview[rowIndex];
          if (requirePetReference) assignUniquePetReference(row);
          if (!validatePetUploadRow(row, "row " + (rowIndex + 1), requirePetReference, row)) return false;
        }
        recalculatePetUploadTotal();
        return true;
      }
      function petLinePayloads(petId) {
        return (vm.uploadPreview || []).map(function (row) {
          applyPetProjectDefaults(row);
          assignUniqueLineId(row, row);
          calculatePetUploadRow(row, false);
          return {
            spendItemId: row.spendItemId || null,
            petId: petId || row.petId || 0,
            serialNo: row.serialNo,
            lineDate: row.lineDate,
            lineId: row.lineId,
            department: row.department,
            head: row.head,
            topic: row.topic,
            vendor: row.vendor,
            description: row.description,
            costType: row.costType,
            unitType: row.unitType,
            units: parseNumericInput(row.units),
            unitPrice: parseNumericInput(row.unitPrice),
            currency: row.currency,
            foreignAmount: parseNumericInput(row.foreignAmount),
            exchangeRate: currencyRateToLocal(row.currency, row.exchangeRate),
            aedAmount: parseNumericInput(row.aedAmount),
            contingencyPercent: parseNumericInput(row.contingencyPercent),
            finalAed: parseNumericInput(row.finalAed),
            yearlyRecurrence: blankNumericInput(row.yearlyRecurrence) ? null : parseNumericInput(row.yearlyRecurrence),
            glNumber: row.glNumber,
          };
        });
      }
      function petLineVendorPayloads(petId) {
        return (vm.uploadPreview || []).map(function (row) {
          return { spendItemId: row.spendItemId || null, petId: petId || row.petId || 0, vendor: row.vendor };
        });
      }
      function validatePetLineVendors() {
        for (var rowIndex = 0; rowIndex < (vm.uploadPreview || []).length; rowIndex++) {
          if (!String(vm.uploadPreview[rowIndex].vendor || "").trim()) return petUploadRowError("row " + (rowIndex + 1), "vendor", "Vendor is required.");
        }
        return true;
      }
      function savePetUploadRows(projectId, onDone, reviewRequired) {
        if (!validatePetUploadRows(true)) return;
        var rows = (vm.uploadPreview || []).map(function (row) {
          assignUniqueLineId(row, row);
          var payload = angular.copy(row);
          payload.petReference = ensurePetReferenceNo();
          payload.serialNo = row.serialNo;
          payload.lineDate = row.lineDate;
          payload.lineId = row.lineId;
          payload.units = parseNumericInput(payload.units);
          payload.unitPrice = parseNumericInput(payload.unitPrice);
          payload.foreignAmount = parseNumericInput(payload.foreignAmount);
          payload.exchangeRate = parseNumericInput(payload.exchangeRate) || 1;
          payload.aedAmount = parseNumericInput(payload.aedAmount);
          payload.contingencyPercent = parseNumericInput(payload.contingencyPercent);
          payload.finalAed = parseNumericInput(payload.finalAed);
          payload.yearlyRecurrence = blankNumericInput(payload.yearlyRecurrence) ? null : parseNumericInput(payload.yearlyRecurrence);
          if (angular.isDefined(reviewRequired)) payload.reviewRequired = !!reviewRequired;
          return payload;
        });
        $http.post("api/portfolio/bulk/pet/" + projectId + "/rows", rows).then(function (response) {
          notice((response.data.imported || 0) + " PET row(s) saved.");
          vm.uploadFile = null;
          vm.close();
          loadVendors(false);
          loadDashboard().then(function () { if (onDone) onDone(); });
        }, function (response) {
          noticeError(responseMessage(response, "Unable to save PET rows."));
        });
      }
      vm.deleteProject = function (project) {
        var isOpexContract = vm.isOpexContract(project);
        var itemLabel = isOpexContract ? "OPEX Contract " + vm.projectDisplayId(project) : "project " + project.projectCode;
        if (!window.confirm("Delete " + itemLabel + "? This cannot be undone.")) return;
        $http.post("api/portfolio/projects/" + project.projectId + "/delete").then(function () {
          notice(isOpexContract ? "OPEX Contract deleted" : "Project deleted");
          loadDashboard();
        }, function (response) { noticeError(responseMessage(response, isOpexContract ? "Unable to delete this OPEX Contract." : "Unable to delete this project.")); });
      };
      vm.deletePet = function (project, pet) {
        if (!window.confirm("Delete PET " + pet.code + "? This cannot be undone.")) return;
        $http.post("api/portfolio/pets/" + pet.petId + "/delete").then(function () {
          notice("PET deleted");
          refreshProjectPets(project.projectId, true);
          loadDashboard();
        }, function (response) { noticeError(responseMessage(response, "Unable to delete this PET.")); });
      };
      vm.deleteBudgetLine = function (project, line) {
        if ((line.invoices || []).length) { noticeError("Budget Line cannot be deleted because it has Invoice(s). Delete the Invoice(s) first."); return; }
        if (!window.confirm("Delete Budget Line " + (line.petReference || line.camId || line.budgetLineId) + "? This cannot be undone.")) return;
        $http.post("api/portfolio/budget-lines/" + line.budgetLineId + "/delete").then(function () {
          notice("Budget line deleted");
          refreshProjectPets(project.projectId, true);
          loadDashboard();
        }, function (response) { noticeError(responseMessage(response, "Unable to delete this Budget Line.")); });
      };
      vm.canDeleteInvoice = function (invoice) {
        var status = String(invoice && invoice.invoiceStatus || "").trim().toLowerCase();
        return status !== "settled" && status !== "paid";
      };
      vm.canSaveCurrentDraft = function () {
        if (!vm.modal || !vm.form) return false;
        if (vm.modal.type === "project") return !vm.form.projectId || !!vm.form.isDraft;
        if (vm.modal.type === "pet") return !vm.petVendorOnly() && (!vm.form.petId || sameStatus(vm.form.status, "Draft"));
        if (vm.modal.type === "budgetLine") return !vm.form.budgetLineId || sameStatus(vm.form.status, "Draft");
        if (vm.modal.type === "invoice") return !vm.form.invoiceId || sameStatus(vm.form.invoiceStatus, "Draft");
        return false;
      };
      vm.deleteInvoice = function (invoice) {
        if (!vm.canDeleteInvoice(invoice)) { noticeError("Settled or Paid invoices cannot be deleted."); return; }
        if (!window.confirm("Delete Invoice " + (invoice.invoiceNumber || invoice.invoiceId) + "? This cannot be undone.")) return;
        var projectId = vm.selectedProject && vm.selectedProject.projectId;
        var budgetLineId = vm.selectedLine && vm.selectedLine.budgetLineId;
        $http.post("api/portfolio/invoices/" + invoice.invoiceId + "/delete").then(function () {
          notice("Invoice deleted");
          vm.invoices = (vm.invoices || []).filter(function (item) { return Number(item.invoiceId) !== Number(invoice.invoiceId); });
          if (vm.selectedLine && vm.selectedLine.invoices) vm.selectedLine.invoices = vm.invoices;
          if (!vm.selectedLine && vm.selectedProject) vm.selectedProject.invoices = vm.invoices;
          loadDashboard().then(function () {
            if (!projectId) return;
            refreshProjectPets(projectId, true).then(function () {
              var refreshedLine = null;
              ((vm.selectedProject && vm.selectedProject.budgetLines) || []).forEach(function (line) {
                if (Number(line.budgetLineId) === Number(budgetLineId)) refreshedLine = line;
              });
              if (refreshedLine) {
                vm.selectedLine = refreshedLine;
                vm.invoices = refreshedLine.invoices || [];
              }
              if (!budgetLineId && vm.selectedProject) vm.invoices = vm.selectedProject.invoices || [];
            });
          });
        }, function (response) { noticeError(responseMessage(response, "Unable to delete this Invoice.")); });
      };
      function refreshProjectPets(projectId, expandRegardless, keepExpandedState) {
        var project = vm.projects.filter(function (p) { return p.projectId === projectId; })[0];
        if (!project) return $q.when();
        project.petsLoaded = false;
        return loadProjectPets(project, expandRegardless, keepExpandedState);
      }
      function refreshProjectsFromDatabase(projectIds) {
        var ids = [];
        (projectIds || []).forEach(function (projectId) {
          if (projectId && ids.indexOf(projectId) < 0) ids.push(projectId);
        });
        return loadDashboard().then(function () {
          return $q.all(ids.map(function (projectId) { return refreshProjectPets(projectId, true); }));
        });
      }
      // Computed once whenever jira/jiraPlan change (not called from the template) - calling this
      // from ng-repeat would rebuild new arrays/objects every digest and trigger an infinite digest loop.
      function computePlanGroups() {
        var byParent = {};
        (vm.jiraPlan || []).forEach(function (activity) {
          var key = activity.parentJiraID || "Unassigned";
          if (!byParent[key]) byParent[key] = [];
          byParent[key].push(activity);
        });
        return Object.keys(byParent).map(function (parentKey) {
          var parent = (vm.jira || []).filter(function (j) { return j.jiraKey === parentKey; })[0];
          return {
            parentKey: parentKey,
            parentName: parent ? parent.summary : parentKey,
            activities: byParent[parentKey],
          };
        });
      }
      vm.activityDuration = function (activity) {
        var start = activity.activityPlannedStartDate || activity.baselineStartDate;
        var end = activity.activityPlannedEndDate || activity.baselineEndDate;
        if (!start || !end) return "";
        var days = Math.round((new Date(end) - new Date(start)) / 86400000);
        return days >= 0 ? days + " days" : "";
      };
      vm.percent = function (value, total) {
        return total ? Math.round(((Number(value) || 0) * 100) / total) : 0;
      };
      function blankNumericInput(value) {
        return value === null || angular.isUndefined(value) || String(value).trim() === "";
      }
      function parseNumericInput(value) {
        if (blankNumericInput(value)) return 0;
        return Number(String(value).replace(/,/g, "")) || 0;
      }
      function currencyRateToLocal(code, fallbackRate) {
        var currencyCode = String(code || "AED").toUpperCase();
        var match = (vm.currencies || []).filter(function (currency) { return String(currency.code || "").toUpperCase() === currencyCode; })[0];
        var rate = parseNumericInput(match && match.rateToLocal);
        if (rate > 0) return rate;
        rate = parseNumericInput(fallbackRate);
        return rate > 0 ? rate : 1;
      }
      vm.currencyOptions = function () {
        var options = [];
        (vm.currencies || []).forEach(function (currency) {
          var code = String(currency.code || "").toUpperCase();
          if (code && currency.isActive !== false && options.indexOf(code) < 0) options.push(code);
        });
        if (options.indexOf("AED") < 0) options.unshift("AED");
        return options;
      };
      vm.statusClass = function (status) {
        var text = (status || "").toLowerCase();
        if (/approved|paid|settled|issued|active|live/.test(text))
          return "approved";
        if (/reject|blocked/.test(text)) return "rejected";
        if (/pending|outstanding|received|review|approval|sent back/.test(text))
          return "pending";
        return "neutral";
      };
      vm.pendingPet = function (project, status) {
        for (var index = 0; index < project.pets.length; index++) if (project.pets[index].status === status) return project.pets[index];
        return null;
      };
      vm.canAddBudgetLine = function (pet) { return pet && pet.status === "Approved"; };
      vm.canMaintainPet = function (pet) { return pet && (pet.status === "Draft" || pet.status === "Pending Review" || pet.status === "Sent Back"); };
      vm.petForNewBudgetLine = function (project) {
        var pets = project && project.pets || [];
        for (var index = 0; index < pets.length; index++) if (vm.canAddBudgetLine(pets[index])) return pets[index];
        return null;
      };
      vm.petFinalAed = function (pet) {
        if (!pet.spendItems || !pet.spendItems.length) return parseNumericInput(pet.requestedAmount);
        return pet.spendItems.reduce(function (total, item) { return total + spendItemApprovedAmount(item); }, 0);
      };
      vm.projectPetRequestTotal = function (project) {
        return ((project && project.pets) || []).reduce(function (total, pet) { return total + parseNumericInput(pet.requestedAmount); }, 0);
      };
      function petBudgetLineTotal(pet, excludeBudgetLineId) {
        return ((pet && pet.budgetLines) || []).reduce(function (total, line) {
          if (excludeBudgetLineId && String(line.budgetLineId) === String(excludeBudgetLineId)) return total;
          return total + parseNumericInput(line.cost);
        }, 0);
      }
      vm.petBudgetLineAvailable = function (pet, excludeBudgetLineId) {
        return Math.max(vm.petFinalAed(pet) - petBudgetLineTotal(pet, excludeBudgetLineId), 0);
      };
      function spendItemApprovedAmount(item) {
        if (!item) return 0;
        var finalAedAmount = !blankNumericInput(item.finalAedAmount) ? item.finalAedAmount : item.FinalAedAmount;
        var finalAed = !blankNumericInput(item.finalAed) ? item.finalAed : item.FinalAed;
        if (!blankNumericInput(finalAedAmount)) return parseNumericInput(finalAedAmount);
        if (!blankNumericInput(finalAed)) return parseNumericInput(finalAed);
        return spendItemFinalAed(item);
      }
      vm.budgetLineSpendItemApprovedAmount = spendItemApprovedAmount;
      function spendItemFinalAed(item) {
        var foreignAmount = spendForeignAmount(item);
        var aedAmount = spendAedAmount(item);
        return aedAmount * (1 + parseNumericInput(item.contingencyPercent) / 100);
      }
      vm.spendFinalAed = spendItemFinalAed;
      function spendForeignAmount(item) {
        if (!blankNumericInput(item && item.units) || !blankNumericInput(item && item.unitPrice)) return parseNumericInput(item && item.units) * parseNumericInput(item && item.unitPrice);
        return parseNumericInput(item && item.foreignAmount);
      }
      function spendAedAmount(item) {
        var foreignAmount = spendForeignAmount(item);
        var rate = currencyRateToLocal(item && item.currency, item && item.exchangeRate);
        return foreignAmount * rate;
      }
      vm.recalculateSpendForm = function () {
        if (!vm.form) return;
        vm.form.currency = String(vm.form.currency || "AED").toUpperCase();
        var rate = currencyRateToLocal(vm.form.currency, vm.form.exchangeRate);
        var foreignAmount = spendForeignAmount(vm.form);
        vm.form.exchangeRate = rate;
        vm.form.foreignAmount = foreignAmount ? Math.round(foreignAmount * 100) / 100 : "";
        vm.form.aedAmount = foreignAmount ? Math.round(foreignAmount * rate * 100) / 100 : "";
      };
      function petFinalAedWithSpend(pet, item) {
        var spendItemId = item && item.spendItemId;
        var existing = ((pet && pet.spendItems) || []).reduce(function (total, current) {
          if (spendItemId && String(current.spendItemId) === String(spendItemId)) return total;
          return total + spendItemFinalAed(current);
        }, 0);
        return existing + spendItemFinalAed(item || {});
      }
      function projectBudgetAmount(project) {
        if (vm.isOpexContract(project)) return parseNumericInput(project && project.contractBudget);
        return parseNumericInput(project && project.budget) || parseNumericInput(project && project.availableBudget);
      }
      vm.projectBudgetAmount = projectBudgetAmount;
      function validatePetRequestAmount(project, pet, requestedAmount) {
        requestedAmount = parseNumericInput(requestedAmount);
        var projectBudget = projectBudgetAmount(project);
        if (projectBudget > 0 && requestedAmount > projectBudget) {
          noticeError("PET Request amount exceeds the Project Budget. Project Budget: " + vm.money(projectBudget) + "; entered amount: " + vm.money(requestedAmount) + ".");
          return false;
        }
        var budgetLineTotal = petBudgetLineTotal(pet);
        if (pet && budgetLineTotal > requestedAmount) {
          noticeError("PET Request amount is below the existing Budget Line total for this PET Reference. Existing Budget Lines total: " + vm.money(budgetLineTotal) + "; entered PET amount: " + vm.money(requestedAmount) + ".");
          return false;
        }
        return true;
      }
      function validateBudgetLineAmount() {
        if (!validateNumericInput(vm.form && vm.form.cost, "Budget Line amount", false)) return false;
        var cost = parseNumericInput(vm.form && vm.form.cost);
        if (cost <= 0) { noticeError("A positive Budget Line amount is required."); return false; }
        vm.form.cost = cost;
        if (vm.form && vm.form.glNumber === "__NO_GL__") vm.form.glNumber = "";
        var available = budgetLineAvailablePetAmount(vm.selectedPet, vm.form && vm.form.budgetLineId);
        if (cost > available) {
          noticeError("Budget Line amount exceeds the Available PET Amount for PET Reference " + (vm.selectedPet && vm.selectedPet.code || "") + ". Available PET Amount: AED " + vm.amount(Math.max(available, 0)) + "; entered amount: AED " + vm.amount(cost) + ".");
          return false;
        }
        if (String(vm.form && vm.form.glNumber || "").trim()) {
          var gl = vm.selectedGlFund();
          if (!gl || !gl.isActive) { noticeError("Selected GL is not active or was not found."); return false; }
          var currentLine = (vm.selectedPet && vm.form && vm.form.budgetLineId && (vm.selectedPet.budgetLines || []).filter(function (line) { return Number(line.budgetLineId) === Number(vm.form.budgetLineId); })[0]) || null;
          var availableGl = parseNumericInput(gl.availableBalance);
          if (currentLine && normalizedGlNumber(currentLine.glNumber) === normalizedGlNumber(gl.glNumber)) availableGl += parseNumericInput(currentLine.cost);
          if (cost > availableGl) {
            noticeError("Budget Line amount exceeds the available GL balance for " + gl.glNumber + ". Available GL balance: " + vm.money(Math.max(availableGl, 0)) + "; entered amount: " + vm.money(cost) + ".");
            return false;
          }
        }
        return true;
      }
      function validateSpendFormAmounts(form) {
        var currency = String(form && form.currency || "AED").toUpperCase();
        if (!validatePetRequiredDropdowns(form, "PET line item")) return false;
        if (!validateNumericInput(form && form.units, "Units", false)) return false;
        if (!validateNumericInput(form && form.unitPrice, "Unit price", false)) return false;
        if (!validateNumericInput(form && form.foreignAmount, "FCY amount", true)) return false;
        if (!validateNumericInput(form && form.exchangeRate, "Exchange rate", currency === "AED")) return false;
        if (!validateNumericInput(form && form.contingencyPercent, "Contingency %", true)) return false;
        return true;
      }
      function validateBudgetSourceAmounts(form) {
        if (!validateNumericInput(form && form.budget, "Budget", false)) return false;
        if (!validateNumericInput(form && form.actualUtilization, "Actual Utilization", false)) return false;
        if (!validateNumericInput(form && form.availableBudget, "Available budget", false)) return false;
        if (!validateNumericInput(form && form.lockedAmount, "Locked Amt", false)) return false;
        if (!validateNumericInput(form && form.netBalance, "Net Balance", false)) return false;
        if (parseNumericInput(form.actualUtilization) < 0) { noticeError("Actual Utilization must be zero or greater."); return false; }
        return true;
      }
      function projectNeedsBudgetSelection(project) {
        return project && project.requiresPet !== false && (!project.budgetType || !project.budgetSourceId);
      }
      function validatePetBudgetSelection(project) {
        if (!projectNeedsBudgetSelection(project || vm.selectedProject)) {
          if (vm.form) vm.form.showBudgetSelectionErrors = false;
          return true;
        }
        if (!vm.form || !vm.form.budgetType || !vm.form.budgetSourceId) {
          if (vm.form) vm.form.showBudgetSelectionErrors = true;
          return false;
        }
        vm.form.showBudgetSelectionErrors = false;
        return true;
      }
      function applyProjectBudgetSelection(project) {
        if (!project || !vm.form || !vm.form.budgetType || !vm.form.budgetSourceId) return;
        var budget = vm.selectedBudgetSource();
        project.budgetType = vm.form.budgetType;
        project.budgetSourceId = vm.form.budgetSourceId;
        project.budgetSource = budget ? budget.externalId : project.budgetSource;
        project.availableBudget = budget ? budget.availableBudget : project.availableBudget;
        project.budget = budget ? budget.budget : project.budget;
      }
      function saveProjectBudgetSelectionIfNeeded(project) {
        if (!projectNeedsBudgetSelection(project)) return $q.when();
        if (!validatePetBudgetSelection(project)) return $q.reject({ handled: true });
        var payload = {
          projectId: project.projectId,
          isJira: !!project.jiraKey,
          jiraKey: project.jiraKey,
          projectName: project.projectName,
          projectType: project.projectType,
          accountableExecLead: project.accountableExecLead,
          accountableExec: project.accountableExec,
          smeLead: project.smeLead,
          projectSize: project.projectSize,
          projectSizingScores: JSON.stringify(project.projectSizingScores || {}),
          projectManager: project.projectManager,
          budgetType: vm.form.budgetType,
          budgetSourceId: vm.form.budgetSourceId,
        };
        return $http.post("api/portfolio/projects", payload).then(function () { applyProjectBudgetSelection(project); });
      }
      function selectedReportProject() {
        if (!vm.reportProjectId) return null;
        return (vm.projects || []).filter(function (project) { return String(project.projectId) === String(vm.reportProjectId); })[0] || null;
      }
      function emptyReportMetrics() {
        return { projectsRegistered: 0, activeProjects: 0, petsApproved: 0, petsOnTrack: 0, petsRejected: 0, invoicesRaised: 0, invoicesOutstanding: 0, invoicesSettled: 0, capexBudget: 0, capexUtilized: 0, opexBudget: 0, opexUtilized: 0 };
      }
      function projectIsActive(project) {
        return project && ["Draft", "PET Rejected", "Rejected", "Cancelled", "Closed"].indexOf(String(project.status || "")) < 0;
      }
      function projectApprovedPetUtilization(project) {
        var pets = (project && project.petsLoaded && project.pets) || [];
        var usageByPet = {};
        (vm.budgetUsage || []).forEach(function (row) {
          if (String(budgetUsageValue(row, "projectId")) !== String(project && project.projectId)) return;
          var petId = budgetUsageValue(row, "petId");
          if (petId == null || Object.prototype.hasOwnProperty.call(usageByPet, String(petId))) return;
          usageByPet[String(petId)] = parseNumericInput(budgetUsageValue(row, "petAmount"));
        });
        var usagePetIds = Object.keys(usageByPet);
        return usagePetIds.length
          ? usagePetIds.reduce(function (total, petId) { return total + usageByPet[petId]; }, 0)
          : pets.filter(function (pet) { return sameStatus(pet.status, "Approved"); }).reduce(function (total, pet) { return total + parseNumericInput(pet.requestedAmount); }, 0);
      }
      function addProjectReportMetrics(metrics, project) {
        var pets = (project && project.petsLoaded && project.pets) || [];
        var invoices = [];
        metrics.projectsRegistered += project ? 1 : 0;
        metrics.activeProjects += projectIsActive(project) ? 1 : 0;
        if (pets.length) {
          metrics.petsApproved += pets.filter(function (pet) { return sameStatus(pet.status, "Approved"); }).length;
          metrics.petsOnTrack += pets.filter(function (pet) { return sameStatus(pet.status, "Pending Review") || sameStatus(pet.status, "Pending Approval"); }).length;
          metrics.petsRejected += pets.filter(function (pet) { return sameStatus(pet.status, "Rejected"); }).length;
          pets.forEach(function (pet) { (pet.budgetLines || []).forEach(function (line) { invoices = invoices.concat(line.invoices || []); }); });
        } else {
          metrics.petsApproved += Number(project && project.approvedPetCount) || 0;
          metrics.petsOnTrack += (Number(project && project.pendingReviewPetCount) || 0) + (Number(project && project.pendingApprovalPetCount) || 0);
          metrics.petsRejected += Number(project && project.rejectedPetCount) || 0;
        }
        metrics.invoicesRaised += invoices.length || Number(project && project.invoiceCount) || 0;
        metrics.invoicesOutstanding += invoices.filter(function (invoice) { return ["raised", "outstanding", "received", "in progress", "resubmitted"].indexOf(String(invoice.invoiceStatus || "").toLowerCase()) >= 0; }).length;
        metrics.invoicesSettled += invoices.filter(function (invoice) { return ["settled", "paid"].indexOf(String(invoice.invoiceStatus || "").toLowerCase()) >= 0; }).length;
        var budget = projectBudgetAmount(project);
        var approvedAmount = projectApprovedPetUtilization(project);
        if (String(project && project.budgetType || "").toUpperCase() === "OPEX") {
          metrics.opexBudget += budget;
          metrics.opexUtilized += approvedAmount;
        } else {
          metrics.capexBudget += budget;
          metrics.capexUtilized += approvedAmount;
        }
      }
      function buildReportSummary(project, metrics, rows) {
        var budgetType = petProjectExpenseHead(project);
        var approvedBudget = project ? (budgetType === "OPEX" ? metrics.opexBudget : metrics.capexBudget) : metrics.capexBudget + metrics.opexBudget;
        var summary = {
          projectName: project ? project.projectName : "All Projects",
          demandId: project ? vm.projectDisplayId(project) : "All",
          budgetType: budgetType || "All",
          approvedBudget: approvedBudget,
          capexId: project ? project.budgetSource || "Not supplied" : "All budget sources",
          totalCommitted: 0,
          totalInvoiced: 0,
          remainingBudget: 0,
          utilization: 0,
          lpoIssued: 0,
          pendingCamLpo: 0,
        };
        var lineMap = {};
        var invoiceMap = {};
        (rows || []).forEach(function (row, index) {
          var countInTotals = sameStatus(row.petStatus || row.PetStatus, "Approved");
          var lineKey = row.budgetLineId || row.BudgetLineId || "row-" + index;
          if (countInTotals && (row.budgetLineId || row.BudgetLineId) && !lineMap[lineKey]) {
            lineMap[lineKey] = row;
            summary.totalCommitted += parseNumericInput(row.cost || row.Cost);
            if (sameStatus(row.lpoStatus || row.LpoStatus, "Issued")) summary.lpoIssued++;
            if (!sameStatus(row.camStatus || row.CamStatus, "Approved") || !sameStatus(row.lpoStatus || row.LpoStatus, "Issued")) summary.pendingCamLpo++;
          } else if (countInTotals && !(row.budgetLineId || row.BudgetLineId) && row.cost != null) {
            summary.totalCommitted += parseNumericInput(row.cost || row.Cost);
          }
          var invoiceId = row.invoiceId || row.InvoiceId;
          var invoiceKey = invoiceId || ((row.invoiceNo || row.InvoiceNo) ? "invoice-" + index : "");
          if (countInTotals && invoiceKey && !invoiceMap[invoiceKey]) {
            invoiceMap[invoiceKey] = true;
            summary.totalInvoiced += parseNumericInput(row.invoiceAmount || row.InvoiceAmount);
          }
        });
        summary.remainingBudget = summary.approvedBudget - summary.totalCommitted;
        summary.utilization = vm.percent(summary.totalCommitted, summary.approvedBudget);
        return summary;
      }
      vm.updateReportView = function () {
        var project = selectedReportProject();
        if (!project) {
          vm.reportMetrics = angular.copy(vm.metrics || emptyReportMetrics());
          if (!vm.reportMetrics.activeProjects) vm.reportMetrics.activeProjects = (vm.projects || []).filter(projectIsActive).length;
          vm.reportBudgetUsage = vm.budgetUsage || [];
          vm.reportSummary = buildReportSummary(null, vm.reportMetrics, vm.reportBudgetUsage);
          return;
        }
        var metrics = emptyReportMetrics();
        addProjectReportMetrics(metrics, project);
        vm.reportMetrics = metrics;
        vm.reportBudgetUsage = (vm.budgetUsage || []).filter(function (row) { return String(row.projectId) === String(project.projectId); });
        vm.reportSummary = buildReportSummary(project, vm.reportMetrics, vm.reportBudgetUsage);
      };
      vm.onReportProjectChange = function () {
        var project = selectedReportProject();
        if (project && !vm.demo && !project.petsLoaded) return refreshProjectPets(project.projectId, true, true).then(function () { vm.updateReportView(); redraw(); });
        vm.updateReportView();
        redraw();
      };
      vm.updateReportProjectView = function (keepPage) {
        var query = (vm.reportProjectSearch || "").toLowerCase();
        var platformFilter = String(vm.reportProjectPlatformFilter || "");
        var departmentFilter = String(vm.reportProjectDepartmentFilter || "");
        vm.reportDepartmentOptions = reportDepartmentOptions();
        var filtered = (vm.projects || []).filter(function (project) {
          var statusMatch = projectHasStatus(project, project.pets || [], vm.reportProjectStatusFilter);
          var budgetTypeMatch = !vm.reportProjectBudgetTypeFilter || String(project.budgetType || "").toUpperCase() === vm.reportProjectBudgetTypeFilter;
          var platformMatch = !platformFilter ||
            (platformFilter === "none" ? vm.isOpexContract(project) && !project.platformId : String(project.platformId || "") === platformFilter);
          var departmentMatch = projectMatchesDepartment(project, departmentFilter);
          var queryMatch = !query || [vm.projectDisplayId(project), project.projectCode, project.jiraKey, project.projectName, project.projectType, project.contractNumber, project.contractYear, project.vendorName, project.budgetType, project.accountableExecLead, project.smeLead, project.projectManager, project.requestorName, project.requestorEmail, project.budgetSource, vm.projectPlatformName(project), vm.projectPlatformDepartment(project), project.status].join(" ").toLowerCase().indexOf(query) >= 0;
          return statusMatch && budgetTypeMatch && platformMatch && departmentMatch && queryMatch;
        });
        buildPlatformReport(vm.projects);
        buildContractReport(vm.projects);
        vm.updatePlatformReportView(keepPage);
        vm.updateContractRegisterView(keepPage);
        var projectSort = vm.reportProjectSort;
        filtered.sort(function (a, b) {
          var left = projectSort.key === "projectId" ? vm.projectDisplayId(a) : projectSort.key === "budget" ? vm.projectBudgetAmount(a) : String(a[projectSort.key] || "").toLowerCase();
          var right = projectSort.key === "projectId" ? vm.projectDisplayId(b) : projectSort.key === "budget" ? vm.projectBudgetAmount(b) : String(b[projectSort.key] || "").toLowerCase();
          return (left < right ? -1 : left > right ? 1 : 0) * (projectSort.desc ? -1 : 1);
        });
        vm.reportProjectFilteredCount = filtered.length;
        vm.reportProjectPageCount = Math.max(1, Math.ceil(filtered.length / vm.reportProjectPageSize));
        if (!keepPage || vm.reportProjectPage > vm.reportProjectPageCount) vm.reportProjectPage = 1;
        var start = (vm.reportProjectPage - 1) * vm.reportProjectPageSize;
        vm.visibleReportProjects = filtered.slice(start, start + vm.reportProjectPageSize);
      };
      vm.sortReportProjects = function (key) {
        vm.reportProjectSort = { key: key, desc: vm.reportProjectSort.key === key ? !vm.reportProjectSort.desc : false };
        vm.updateReportProjectView(true);
        redraw();
      };
      function directContractInvoices(project) {
        return (vm.vendorInvoiceSource || []).filter(function (invoice) { return Number(invoice.projectId) === Number(project.projectId); });
      }
      function buildContractReport(projects) {
        var contracts = (projects || []).filter(vm.isOpexContract);
        vm.activeOpexContractCount = contracts.filter(function (project) {
          return sameStatus(project.contractStatus || "Open", "Open") && !project.isExpiredUnclosed;
        }).length;
        vm.contractReportRows = contracts.map(function (project) {
          var invoices = directContractInvoices(project).filter(function (invoice) { return !sameStatus(invoice.invoiceStatus, "Rejected"); });
          var pendingInvoices = invoices.filter(function (invoice) { return !sameStatus(invoice.invoiceStatus, "Paid") && !sameStatus(invoice.invoiceStatus, "Settled"); });
          return {
            project: project,
            invoiceCount: invoices.length,
            invoicedAmount: invoices.reduce(function (total, invoice) { return total + (parseNumericInput(invoice.invoiceAmount) || 0); }, 0),
            pendingPaymentAmount: pendingInvoices.reduce(function (total, invoice) { return total + (parseNumericInput(invoice.invoiceAmount) || 0); }, 0),
            invoiceSummary: invoices.map(function (invoice) { return [invoice.invoiceNumber, invoice.invoiceStatus].filter(Boolean).join(" · "); }).join(", ")
          };
        }).sort(function (a, b) {
          var aEnd = a.project.daysToExpiry == null ? Number.MAX_VALUE : Number(a.project.daysToExpiry);
          var bEnd = b.project.daysToExpiry == null ? Number.MAX_VALUE : Number(b.project.daysToExpiry);
          return aEnd - bEnd || String(a.project.contractNumber || "").localeCompare(String(b.project.contractNumber || ""));
        });
      }
      vm.openReportContract = function (row) {
        if (row && row.project) vm.openProject(row.project);
      };
      vm.openOpexBudget = function (project) {
        if (!project || (!vm.hasRole("Admin") && !vm.hasRole("Master"))) return;
        vm.opexBudgetRows = [];
        vm.opexBudgetHistory = [];
        vm.opexBudgetLoading = true;
        vm.opexBudgetError = "";
        vm.modal = { type: "opexBudget", kicker: "OPEX CONTRACT BUDGET", title: "Annual budgets · " + (project.contractNumber || project.projectName), submit: "Save annual budget", projectId: project.projectId, contractBudget: vm.projectBudgetAmount(project) };
        vm.form = { budgetYear: new Date().getFullYear(), annualBudget: 0, carryForwardAmount: 0, returnedAmount: 0 };
        $http.get("api/portfolio/projects/" + project.projectId + "/opex-budgets").then(function (response) {
          var data = response.data || {};
          vm.opexBudgetRows = data.budgets || [];
          vm.opexBudgetHistory = data.history || [];
          vm.modal.contractBudget = data.contractBudget == null ? vm.modal.contractBudget : Number(data.contractBudget);
          vm.selectOpexBudgetYear();
          vm.opexBudgetLoading = false;
        }, function (response) {
          vm.opexBudgetLoading = false;
          vm.opexBudgetError = responseMessage(response, "Unable to load annual OPEX budgets.");
        });
        redraw();
      };
      vm.selectOpexBudgetYear = function () {
        var year = Number(vm.form && vm.form.budgetYear);
        var row = (vm.opexBudgetRows || []).filter(function (item) { return Number(item.budgetYear || item.BudgetYear) === year; })[0];
        vm.form.annualBudget = row ? Number(row.annualBudget != null ? row.annualBudget : row.AnnualBudget) : 0;
        vm.form.carryForwardAmount = row ? Number(row.carryForwardAmount != null ? row.carryForwardAmount : row.CarryForwardAmount) : 0;
        vm.form.returnedAmount = row ? Number(row.returnedAmount != null ? row.returnedAmount : row.ReturnedAmount) : 0;
      };
      function saveOpexContractBudget() {
        var payload = {
          budgetYear: Number(vm.form.budgetYear),
          annualBudget: parseNumericInput(vm.form.annualBudget),
          carryForwardAmount: parseNumericInput(vm.form.carryForwardAmount) || 0,
          returnedAmount: parseNumericInput(vm.form.returnedAmount) || 0,
        };
        if (payload.annualBudget == null || payload.carryForwardAmount < 0 || payload.returnedAmount < 0) { noticeError("Enter valid non-negative budget amounts."); return; }
        $http.post("api/portfolio/projects/" + vm.modal.projectId + "/opex-budgets", payload).then(function () {
          notice("Annual OPEX budget saved");
          $http.get("api/portfolio/projects/" + vm.modal.projectId + "/opex-budgets").then(function (response) {
            var data = response.data || {};
            vm.opexBudgetRows = data.budgets || [];
            vm.opexBudgetHistory = data.history || [];
            vm.selectOpexBudgetYear();
            redraw();
          }, function (response) { vm.opexBudgetError = responseMessage(response, "Budget saved, but the latest history could not be loaded."); redraw(); });
        }, function (response) { noticeError(responseMessage(response, "Unable to save the annual OPEX budget.")); });
      }
      // Platform-wise summary of OPEX Contracts, grouped by the standardized Platform ID.
      function buildPlatformReport(projects) {
        var optionsById = {};
        (vm.platforms || []).forEach(function (platform) { optionsById[platform.platformId] = { platformId: String(platform.platformId), name: platform.name, department: vm.departmentDisplayName(platform.department) }; });
        (vm.projects || []).forEach(function (project) {
          if (project.platformId && !optionsById[project.platformId]) optionsById[project.platformId] = { platformId: String(project.platformId), name: project.platformName || "Platform " + project.platformId, department: vm.projectPlatformDepartment(project) };
        });
        vm.reportPlatformOptions = Object.keys(optionsById).map(function (key) { return optionsById[key]; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
        var groups = {};
        (projects || []).filter(vm.isOpexContract).forEach(function (project) {
          var key = project.platformId ? String(project.platformId) : "none";
          var group = groups[key] || (groups[key] = { key: key, name: project.platformId ? (project.platformName || (optionsById[project.platformId] || {}).name) : "Not assigned", department: vm.projectPlatformDepartment(project), contracts: 0, petCount: 0, budgetLineCount: 0, invoiceCount: 0, totalBudget: 0, invoicedAmount: 0 });
          group.contracts++;
          group.petCount += Number(project.petCount) || 0;
          group.budgetLineCount += Number(project.budgetLineCount) || 0;
          var invoices = directContractInvoices(project).filter(function (invoice) { return !sameStatus(invoice.invoiceStatus, "Rejected"); });
          group.invoiceCount += invoices.length;
          group.totalBudget += Number(vm.projectBudgetAmount(project)) || 0;
          group.invoicedAmount += invoices.reduce(function (total, invoice) { return total + (parseNumericInput(invoice.invoiceAmount) || 0); }, 0);
        });
        vm.platformReportRows = Object.keys(groups).map(function (key) { return groups[key]; }).sort(function (a, b) {
          if (a.key === "none") return 1;
          if (b.key === "none") return -1;
          return String(a.name).localeCompare(String(b.name));
        });
        vm.platformReportRows.forEach(function (row) { row.outstandingAmount = row.totalBudget - row.invoicedAmount; });
      }
      vm.filterReportByPlatform = function (row) {
        vm.reportProjectPlatformFilter = row ? row.key : "";
        vm.reportSection = "projects";
        vm.tab = "reports";
        closeNavigationAfterSelection();
        saveBrowserNavigation(false);
        vm.updateReportProjectView();
        redraw();
      };
      vm.updatePlatformReportView = function (keepPage) {
        var query = String(vm.platformReportSearch || "").trim().toLowerCase();
        var sort = vm.platformReportSort;
        var filtered = (vm.platformReportRows || []).filter(function (row) {
          return !query || [row.name, row.department, row.contracts, row.invoiceCount].join(" ").toLowerCase().indexOf(query) >= 0;
        }).sort(function (a, b) {
          var left = a[sort.key];
          var right = b[sort.key];
          return (left < right ? -1 : left > right ? 1 : 0) * (sort.desc ? -1 : 1);
        });
        vm.platformReportFilteredCount = filtered.length;
        vm.platformReportPageCount = Math.max(1, Math.ceil(filtered.length / vm.platformReportPageSize));
        if (!keepPage || vm.platformReportPage > vm.platformReportPageCount) vm.platformReportPage = 1;
        var start = (vm.platformReportPage - 1) * vm.platformReportPageSize;
        vm.visiblePlatformReportRows = filtered.slice(start, start + vm.platformReportPageSize);
      };
      vm.sortPlatformReport = function (key) {
        vm.platformReportSort = { key: key, desc: vm.platformReportSort.key === key ? !vm.platformReportSort.desc : false };
        vm.updatePlatformReportView();
        redraw();
      };
      vm.changePlatformReportPage = function (page) {
        vm.platformReportPage = Math.max(1, Math.min(vm.platformReportPageCount, page));
        vm.updatePlatformReportView(true);
        redraw();
      };
      vm.updateContractRegisterView = function (keepPage) {
        var query = String(vm.contractReportSearch || "").trim().toLowerCase();
        var statusFilter = vm.contractReportStatusFilter;
        var sort = vm.contractReportSort;
        var filtered = (vm.contractReportRows || []).filter(function (row) {
          var project = row.project;
          var statusMatch = !statusFilter || (statusFilter === "expired" ? !!project.isExpiredUnclosed : statusFilter === "active" ? sameStatus(project.contractStatus || "Open", "Open") && !project.isExpiredUnclosed : sameStatus(project.contractStatus || "Open", statusFilter));
          var departmentMatch = projectMatchesDepartment(project, vm.reportProjectDepartmentFilter);
          var queryMatch = !query || [project.contractNumber, project.contractYear, project.projectName, project.vendorName, vm.projectPlatformName(project), vm.projectPlatformDepartment(project), project.contractStatus, row.invoiceSummary].join(" ").toLowerCase().indexOf(query) >= 0;
          return statusMatch && departmentMatch && queryMatch;
        }).sort(function (a, b) {
          function sortValue(row) {
            if (sort.key === "expiry") return row.project.daysToExpiry == null ? Number.MAX_VALUE : Number(row.project.daysToExpiry);
            if (sort.key === "budget") return vm.projectBudgetAmount(row.project);
            if (sort.key === "invoicedAmount" || sort.key === "pendingPaymentAmount" || sort.key === "invoiceCount") return row[sort.key];
            return String(row.project[sort.key] || "").toLowerCase();
          }
          var left = sortValue(a);
          var right = sortValue(b);
          return (left < right ? -1 : left > right ? 1 : 0) * (sort.desc ? -1 : 1);
        });
        vm.contractReportFilteredCount = filtered.length;
        vm.contractReportPageCount = Math.max(1, Math.ceil(filtered.length / vm.contractReportPageSize));
        if (!keepPage || vm.contractReportPage > vm.contractReportPageCount) vm.contractReportPage = 1;
        var start = (vm.contractReportPage - 1) * vm.contractReportPageSize;
        vm.visibleContractReportRows = filtered.slice(start, start + vm.contractReportPageSize);
      };
      vm.sortContractReport = function (key) {
        vm.contractReportSort = { key: key, desc: vm.contractReportSort.key === key ? !vm.contractReportSort.desc : false };
        vm.updateContractRegisterView();
        redraw();
      };
      vm.changeContractReportPage = function (page) {
        vm.contractReportPage = Math.max(1, Math.min(vm.contractReportPageCount, page));
        vm.updateContractRegisterView(true);
        redraw();
      };
      // Budget line Status (stored in BudgetLines.CamStatus) lifecycle: Raised to Vendor > Memo in Progress > Memo Approved > LPO in Progress > LPO Approved > Completed.
      vm.approvalMonitorStages = {
        cam: { key: "cam", label: "CAM Pending", statuses: ["Raised to Vendor", "Memo in Progress"], dateField: "camCreatedDate", dateLabel: "CAM created" },
        lpo: { key: "lpo", label: "LPO Pending", statuses: ["Memo Approved", "LPO in Progress"], dateField: "camApprovedDate", dateLabel: "CAM approved" },
      };
      function approvalMonitorStageFor(status) {
        return ["cam", "lpo"].filter(function (key) {
          return vm.approvalMonitorStages[key].statuses.some(function (item) { return sameStatus(status, item); });
        })[0] || "";
      }
      function localDateOnly(value) {
        if (!value) return null;
        if (angular.isDate(value)) return isNaN(value.getTime()) ? null : new Date(value.getFullYear(), value.getMonth(), value.getDate());
        var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
        if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        var parsed = new Date(value);
        return isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      }
      function approvalMonitorSourceLines() {
        if (!vm.demo) return vm.approvalMonitorSource || [];
        var lines = [];
        (vm.projects || []).forEach(function (project) {
          (project.pets || []).forEach(function (pet) {
            if (!sameStatus(pet.status, "Approved")) return;
            (pet.budgetLines || []).forEach(function (line) {
              lines.push(angular.extend({}, line, { projectId: project.projectId, petId: pet.petId, petCode: pet.code, petStatus: pet.status, petAmount: pet.requestedAmount }));
            });
          });
        });
        return lines;
      }
      function vendor360SourceLines() {
        if (!vm.demo) return vm.vendor360LineSource || [];
        var lines = [];
        (vm.projects || []).forEach(function (project) {
          (project.pets || []).forEach(function (pet) {
            (pet.budgetLines || []).forEach(function (line) {
              lines.push(angular.extend({}, line, { projectId: project.projectId, petId: pet.petId, petCode: pet.code, petStatus: pet.status, petAmount: pet.requestedAmount }));
            });
          });
        });
        return lines;
      }
      function buildApprovalMonitorRows() {
        var projectsById = {};
        var seen = {};
        var today = localDateOnly(new Date());
        (vm.projects || []).forEach(function (project) { projectsById[String(project.projectId)] = project; });
        return approvalMonitorSourceLines().reduce(function (rows, line) {
          var stageKey = approvalMonitorStageFor(line.camStatus);
          var project = projectsById[String(line.projectId)];
          var key = String(line.budgetLineId);
          if (!stageKey || !project || !sameStatus(line.petStatus, "Approved") || seen[key]) return rows;
          seen[key] = true;
          var stage = vm.approvalMonitorStages[stageKey];
          var stageDate = localDateOnly(line[stage.dateField]);
          var pendingSince = stageDate || localDateOnly(line.createdUtc);
          rows.push({
            stage: stageKey,
            line: line,
            project: project,
            amount: parseNumericInput(line.cost),
            pendingSince: pendingSince,
            pendingSinceLabel: stageDate ? stage.dateLabel : "Budget line created",
            pendingDays: pendingSince ? Math.max(0, Math.round((today - pendingSince) / 86400000)) : null,
          });
          return rows;
        }, []);
      }
      vm.updateApprovalMonitorView = function (keepPage) {
        var rows = buildApprovalMonitorRows();
        var summary = {};
        Object.keys(vm.approvalMonitorStages).forEach(function (key) {
          var stageRows = rows.filter(function (row) { return row.stage === key; });
          var ages = stageRows.map(function (row) { return row.pendingDays; }).filter(function (days) { return days !== null; });
          summary[key] = {
            count: stageRows.length,
            total: stageRows.reduce(function (total, row) { return total + row.amount; }, 0),
            oldestDays: ages.length ? Math.max.apply(null, ages) : null,
          };
        });
        vm.approvalMonitorSummary = summary;
        var query = (vm.approvalMonitorSearch || "").toLowerCase();
        var filtered = rows.filter(function (row) {
          if (row.stage !== vm.approvalMonitorFilter) return false;
          var line = row.line;
          var project = row.project;
          return !query || [vm.projectDisplayId(project), project.projectName, project.projectType, project.budgetType, project.budgetSource, project.projectManager, line.petCode, line.petReference, line.vendor, line.justification, line.glNumber, line.camId, line.camStatus, line.lpoRequest].join(" ").toLowerCase().indexOf(query) >= 0;
        }).sort(function (a, b) {
          var key = vm.approvalMonitorSortKey;
          var left = key === "pendingDays" ? (a.pendingDays == null ? -1 : a.pendingDays) : key === "amount" ? a.amount : String(key === "project" ? a.project.projectName : key === "vendor" ? a.line.vendor : a.line.camStatus || "").toLowerCase();
          var right = key === "pendingDays" ? (b.pendingDays == null ? -1 : b.pendingDays) : key === "amount" ? b.amount : String(key === "project" ? b.project.projectName : key === "vendor" ? b.line.vendor : b.line.camStatus || "").toLowerCase();
          return (left < right ? -1 : left > right ? 1 : 0) * (vm.approvalMonitorSortDesc ? -1 : 1) || Number(a.line.budgetLineId) - Number(b.line.budgetLineId);
        });
        vm.approvalMonitorFilteredCount = filtered.length;
        vm.approvalMonitorFilteredTotal = filtered.reduce(function (total, row) { return total + row.amount; }, 0);
        vm.approvalMonitorPageCount = Math.max(1, Math.ceil(filtered.length / vm.approvalMonitorPageSize));
        if (!keepPage || vm.approvalMonitorPage > vm.approvalMonitorPageCount) vm.approvalMonitorPage = 1;
        var start = (vm.approvalMonitorPage - 1) * vm.approvalMonitorPageSize;
        vm.visibleApprovalMonitorRows = filtered.slice(start, start + vm.approvalMonitorPageSize);
      };
      vm.approvalMonitorReady = function () { return vm.demo || (vm.approvalMonitorLoaded && !vm.approvalMonitorError); };
      vm.changeApprovalMonitorPage = function (page) { vm.approvalMonitorPage = Math.max(1, Math.min(vm.approvalMonitorPageCount, page)); vm.updateApprovalMonitorView(true); redraw(); };
      vm.toggleApprovalMonitorSort = function () { vm.approvalMonitorSortDesc = !vm.approvalMonitorSortDesc; vm.updateApprovalMonitorView(true); redraw(); };
      function scrollToReportElement(id) {
        $timeout(function () {
          var element = document.getElementById(id);
          if (element && element.scrollIntoView) element.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 0, false);
      }
      vm.openApprovalMonitor = function (stageKey) {
        if (!vm.approvalMonitorStages[stageKey]) return;
        if (vm.approvalMonitorFilter !== stageKey) vm.approvalMonitorSearch = "";
        vm.approvalMonitorFilter = stageKey;
        vm.updateApprovalMonitorView();
        redraw();
        scrollToReportElement("approval-monitor-list");
      };
      vm.closeApprovalMonitor = function () {
        vm.approvalMonitorFilter = "";
        vm.updateApprovalMonitorView();
        redraw();
        scrollToReportElement("approval-monitoring");
      };
      vm.editApprovalMonitorLine = function (row) {
        if (!row || !vm.can("request")) return;
        function openLine() {
          var pet = projectPetById(row.project, row.line.petId);
          var line = pet && (pet.budgetLines || []).filter(function (item) { return Number(item.budgetLineId) === Number(row.line.budgetLineId); })[0];
          if (!line) { noticeError("This budget line is no longer available. Refresh to see the latest records."); return; }
          vm.openBudgetLine(pet, line);
        }
        if (!vm.demo) return refreshProjectPets(row.project.projectId, false, true).then(openLine);
        openLine();
      };
      function loadApprovalMonitoring() {
        vm.approvalMonitorLoading = true;
        return $http.get("api/portfolio/approval-monitoring", { params: { _: Date.now() } }).then(function (response) {
          vm.approvalMonitorSource = angular.isArray(response.data) ? response.data : [];
          vm.approvalMonitorError = "";
        }, function (response) {
          vm.approvalMonitorSource = [];
          vm.approvalMonitorError = responseMessage(response, "Unable to load approval monitoring.");
        }).then(function () {
          vm.approvalMonitorLoading = false;
          vm.approvalMonitorLoaded = true;
          vm.updateApprovalMonitorView(true);
          redraw();
        });
      }
      // Existing business statuses: invoice "outstanding" set (vw_ManagementDashboard), GL exclusions (sp_SaveBudgetLine), budget line Status dropdown.
      var pendingInvoiceStatuses = ["Raised", "Received", "Outstanding", "In Progress", "Resubmitted"];
      var excludedBudgetLineStatuses = ["Rejected", "Cancelled"];
      var lpoStageStatuses = ["LPO in Progress", "LPO Approved", "Completed"];
      function statusIn(status, list) {
        return list.some(function (item) { return sameStatus(status, item); });
      }
      function daysSince(value) {
        var date = localDateOnly(value);
        return date ? Math.max(0, Math.round((localDateOnly(new Date()) - date) / 86400000)) : null;
      }
      function vendorKey(name) {
        return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
      }
      function vendorInvoiceSourceRows() {
        if (!vm.demo) return vm.vendorInvoiceSource || [];
        var rows = [];
        vendor360SourceLines().forEach(function (line) {
          (line.invoices || []).forEach(function (invoice) { rows.push(angular.extend({}, invoice, { budgetLineId: line.budgetLineId })); });
        });
        return rows;
      }
      function notePendingItem(target, item) {
        if (item.days === null) return;
        if (!target.oldest || item.days > target.oldest.days) target.oldest = item;
      }
      function buildVendorSpendRows() {
        var projectsById = {};
        var pendingByLine = {};
        var vendors = {};
        var lineIndex = {};
        var seenInvoices = {};
        (vm.projects || []).forEach(function (project) { projectsById[String(project.projectId)] = project; });
        buildApprovalMonitorRows().forEach(function (row) { pendingByLine[String(row.line.budgetLineId)] = row; });
        vendor360SourceLines().forEach(function (line) {
          var id = String(line.budgetLineId);
          var project = projectsById[String(line.projectId)];
          if (!project || lineIndex[id]) return;
          var key = vendorKey(line.vendor);
          var vendor = vendors[key] || (vendors[key] = { key: key, name: String(line.vendor || "").trim() || "Not supplied", lines: [], invoices: [], directContracts: {}, projectMap: {}, projects: [], awarded: 0, utilized: 0, camPendingCount: 0, lpoPendingCount: 0, invoicePendingCount: 0, pendingValue: 0, oldest: null });
          var pending = pendingByLine[id] || null;
          var countsInSummary = sameStatus(line.petStatus, "Approved") && !statusIn(line.camStatus, excludedBudgetLineStatuses);
          var entry = {
            line: line,
            project: project,
            vendor: vendor,
            amount: parseNumericInput(line.cost),
            invoiced: 0,
            pending: pending,
            countsInSummary: countsInSummary,
            camPending: approvalMonitorStageFor(line.camStatus) === "cam",
            lpoPending: approvalMonitorStageFor(line.camStatus) === "lpo",
            camPendingDays: daysSince(line.camCreatedDate || line.createdUtc),
            lpoPendingDays: daysSince(line.camApprovedDate || line.createdUtc),
            isLpo: !!String(line.lpoRequest || "").trim() || !!String(line.lpoStatus || "").trim() || !!line.lpoIssueDate || statusIn(line.camStatus, lpoStageStatuses) || !!(pending && pending.stage === "lpo"),
            isActiveContract: !sameStatus(line.camStatus, "Completed") && (sameStatus(line.camStatus, "LPO Approved") || sameStatus(line.lpoStatus, "Issued")),
          };
          lineIndex[id] = entry;
          vendor.lines.push(entry);
          var projectKey = String(project.projectId);
          var projectEntry = vendor.projectMap[projectKey];
          if (!projectEntry) {
            projectEntry = vendor.projectMap[projectKey] = { project: project, lineCount: 0, contractCount: 0, awarded: 0, utilized: 0, pendingValue: 0 };
            vendor.projects.push(projectEntry);
          }
          projectEntry.lineCount++;
          if (countsInSummary) {
            vendor.hasAwardedLine = true;
            vendor.awarded += entry.amount;
            projectEntry.awarded += entry.amount;
          }
          if (!pending) return;
          if (pending.stage === "cam") vendor.camPendingCount++;
          else vendor.lpoPendingCount++;
          vendor.pendingValue += pending.amount;
          projectEntry.pendingValue += pending.amount;
          notePendingItem(vendor, { type: pending.stage === "cam" ? "CAM" : "LPO", reference: line.camId || line.petReference || line.petCode, days: pending.pendingDays });
        });
        (vm.projects || []).filter(vm.isOpexContract).forEach(function (project) {
          var name = String(project.vendorName || "").trim();
          if (!name) return;
          var key = vendorKey(name);
          var vendor = vendors[key] || (vendors[key] = { key: key, name: name, lines: [], invoices: [], directContracts: {}, projectMap: {}, projects: [], awarded: 0, utilized: 0, camPendingCount: 0, lpoPendingCount: 0, invoicePendingCount: 0, pendingValue: 0, oldest: null });
          var projectKey = String(project.projectId);
          var projectEntry = vendor.projectMap[projectKey];
          if (!projectEntry) {
            projectEntry = vendor.projectMap[projectKey] = { project: project, lineCount: 0, contractCount: 0, awarded: 0, utilized: 0, pendingValue: 0 };
            vendor.projects.push(projectEntry);
          }
          var amount = parseNumericInput(vm.projectBudgetAmount(project));
          var contractEntry = {
            project: project,
            vendor: vendor,
            line: { petReference: project.contractNumber, vendor: name, camId: project.memoCamId, camStatus: project.memoCamStatus, lpoRequest: project.lpoSoNumber, lpoStatus: project.contractStatus },
            amount: amount,
            invoiced: 0,
            countsInSummary: true,
            directContract: true
          };
          vendor.directContracts[projectKey] = contractEntry;
          vendor.hasAwardedLine = true;
          vendor.awarded += amount;
          projectEntry.contractCount++;
          projectEntry.awarded += amount;
        });
        vendorInvoiceSourceRows().forEach(function (invoice) {
          var entry = lineIndex[String(invoice.budgetLineId)];
          if (!entry && invoice.projectId != null) {
            var contractProject = projectsById[String(invoice.projectId)];
            var contractVendor = contractProject && vendors[vendorKey(contractProject.vendorName)];
            entry = contractVendor && contractVendor.directContracts[String(contractProject.projectId)];
          }
          var invoiceKey = invoice.invoiceId != null ? String(invoice.invoiceId) : "";
          if (!entry || (invoiceKey && seenInvoices[invoiceKey])) return;
          if (invoiceKey) seenInvoices[invoiceKey] = true;
          var vendor = entry.vendor;
          var projectEntry = vendor.projectMap[String(entry.project.projectId)];
          var isPending = statusIn(invoice.invoiceStatus, pendingInvoiceStatuses);
          var item = { invoice: invoice, entry: entry, amount: parseNumericInput(invoice.invoiceAmount), isPending: isPending, days: isPending ? daysSince(invoice.createdUtc) : null };
          vendor.invoices.push(item);
          var isRejected = sameStatus(invoice.invoiceStatus, "Rejected");
          if (!isRejected) entry.invoiced += item.amount;
          if (entry.countsInSummary && !isRejected) {
            vendor.utilized += item.amount;
            projectEntry.utilized += item.amount;
          }
          if (!entry.countsInSummary || !isPending || isRejected) return;
          vendor.invoicePendingCount++;
          vendor.pendingValue += item.amount;
          projectEntry.pendingValue += item.amount;
          notePendingItem(vendor, { type: "Invoice", reference: invoice.invoiceNumber, days: item.days });
        });
        var rows = Object.keys(vendors).filter(function (key) { return vendors[key].hasAwardedLine; }).map(function (key) {
          var vendor = vendors[key];
          vendor.outstanding = vendor.awarded - vendor.utilized;
          vendor.pendingCount = vendor.camPendingCount + vendor.lpoPendingCount + vendor.invoicePendingCount;
          vendor.utilizationPercent = vm.percent(vendor.utilized, vendor.awarded);
          var platformNames = [];
          var departmentNames = [];
          vendor.projects.forEach(function (item) {
            var platformName = vm.projectPlatformName(item.project);
            var departmentName = vm.projectPlatformDepartment(item.project) || "Not assigned";
            if (platformNames.indexOf(platformName) < 0) platformNames.push(platformName);
            if (departmentNames.indexOf(departmentName) < 0) departmentNames.push(departmentName);
          });
          vendor.platformSummary = platformNames.join(", ");
          vendor.departmentSummary = departmentNames.join(", ");
          return vendor;
        }).sort(function (a, b) { return b.awarded - a.awarded || b.utilized - a.utilized || a.name.localeCompare(b.name); });
        rows.forEach(function (vendor, index) { vendor.rank = index + 1; });
        return rows;
      }
      vm.expenditureDimensionLabel = function () {
        return { year: "Year", department: "Department", vendor: "Vendor", platform: "Platform", project: "Project" }[vm.expenditureDimension] || "Department";
      };
      vm.updateExpenditureReport = function () {
        var projectsById = {};
        var years = {};
        var dimensions = {};
        var departmentProjects = {};
        var summary = { invoiceCount: 0, capex: 0, opex: 0, total: 0 };
        var startDate = localDateOnly(vm.expenditureStartDate);
        var endDate = localDateOnly(vm.expenditureEndDate);
        var departmentFilter = vm.expenditureDimension === "department" ? String(vm.expenditureDepartmentFilter || "") : "";
        var platformFilter = String(vm.expenditurePlatformFilter || "").trim().toLowerCase();
        var platformOptions = [];
        function addUnique(list, value) {
          if (value && list.indexOf(value) < 0) list.push(value);
        }
        function matchesPlatformFilter(platformName) {
          return !platformFilter || String(platformName || "").trim().toLowerCase() === platformFilter;
        }
        (vm.projects || []).forEach(function (project) { projectsById[String(project.projectId)] = project; });
        (vm.platforms || []).forEach(function (platform) { addUnique(platformOptions, platform.name); });
        (vm.projects || []).forEach(function (project) {
          if (!vm.isOpexContract(project)) return;
          var platformName = vm.projectPlatformName(project);
          if (platformName !== "Not assigned") addUnique(platformOptions, platformName);
        });
        (vm.vendorInvoiceSource || []).forEach(function (invoice) {
          if (sameStatus(invoice.invoiceStatus, "Rejected")) return;
          var invoiceDate = localDateOnly(invoice.invoiceDate || invoice.createdUtc);
          if (!invoiceDate || (startDate && invoiceDate < startDate) || (endDate && invoiceDate > endDate)) return;
          var year = String(invoiceDate.getFullYear());
          years[year] = true;
          var project = projectsById[String(invoice.projectId)] || null;
          var platformName = vm.projectPlatformName(project);
          var platformDepartment = vm.projectPlatformDepartment(project);
          var departmentName = vm.departmentDisplayName(invoice.department) || platformDepartment || "Not supplied";
          if (platformName !== "Not assigned") addUnique(platformOptions, platformName);
          if (vm.expenditureYear && vm.expenditureYear !== year) return;
          if (departmentFilter && departmentName !== departmentFilter && platformDepartment !== departmentFilter) return;
          if (!matchesPlatformFilter(platformName)) return;
          var budgetType = project && (vm.isOpexContract(project) || String(project.budgetType || "").toUpperCase() === "OPEX") ? "OPEX" : "CAPEX";
          var amount = parseNumericInput(invoice.invoiceAmount) || 0;
          summary.invoiceCount++;
          summary[budgetType.toLowerCase()] += amount;
          summary.total += amount;
          var dimension = vm.expenditureDimension;
          var name = dimension === "year" ? year
            : dimension === "department" ? departmentName
              : dimension === "vendor" ? (invoice.vendorName || (project && project.vendorName) || "Not supplied")
                : dimension === "platform" ? platformName
                  : (project ? vm.projectDisplayId(project) + " · " + project.projectName : "Project not supplied");
          var key = name.toLowerCase();
          var row = dimensions[key] || (dimensions[key] = { name: name, projectId: dimension === "project" && project ? project.projectId : null, invoiceCount: 0, capex: 0, opex: 0, total: 0, platforms: [], departments: [], projectIds: [] });
          row.invoiceCount++;
          row[budgetType.toLowerCase()] += amount;
          row.total += amount;
          addUnique(row.platforms, platformName !== "Not assigned" ? platformName : "");
          addUnique(row.departments, departmentName);
          if (project) addUnique(row.projectIds, String(project.projectId));
          if (departmentFilter && project && (departmentName === departmentFilter || platformDepartment === departmentFilter)) {
            var detailKey = String(project.projectId);
            var detail = departmentProjects[detailKey] || (departmentProjects[detailKey] = {
              projectId: project.projectId, projectName: project.projectName, projectDisplayId: vm.projectDisplayId(project), projectType: project.projectType,
              contractNumber: project.contractNumber, contractYear: project.contractYear, vendorName: project.vendorName,
              platform: platformName, platformDepartment: platformDepartment || "Not assigned", invoiceDepartments: [],
              invoiceCount: 0, capex: 0, opex: 0, total: 0
            });
            detail.invoiceCount++;
            detail[budgetType.toLowerCase()] += amount;
            detail.total += amount;
            addUnique(detail.invoiceDepartments, departmentName);
          }
        });
        if (vm.expenditureDimension === "platform") {
          (vm.projects || []).forEach(function (project) {
            if (!vm.isOpexContract(project) || directContractInvoices(project).length > 0) return;
            var platformName = vm.projectPlatformName(project);
            if (!matchesPlatformFilter(platformName)) return;
            var key = platformName.toLowerCase();
            var row = dimensions[key] || (dimensions[key] = { name: platformName, projectId: null, invoiceCount: 0, capex: 0, opex: 0, total: 0, platforms: [], departments: [], projectIds: [] });
            addUnique(row.platforms, platformName !== "Not assigned" ? platformName : "");
            addUnique(row.departments, vm.projectPlatformDepartment(project));
            addUnique(row.projectIds, String(project.projectId));
          });
        }
        if (departmentFilter) {
          (vm.projects || []).filter(function (project) {
            return vm.isOpexContract(project) && vm.projectPlatformDepartment(project) === departmentFilter;
          }).forEach(function (project) {
            var key = String(project.projectId);
            if (!departmentProjects[key]) departmentProjects[key] = {
              projectId: project.projectId, projectName: project.projectName, projectDisplayId: vm.projectDisplayId(project), projectType: project.projectType,
              contractNumber: project.contractNumber, contractYear: project.contractYear, vendorName: project.vendorName,
              platform: vm.projectPlatformName(project), platformDepartment: vm.projectPlatformDepartment(project), invoiceDepartments: [],
              invoiceCount: 0, capex: 0, opex: 0, total: 0
            };
          });
        }
        vm.expenditureYearOptions = Object.keys(years).sort().reverse();
        vm.expenditurePlatformOptions = platformOptions.sort(function (a, b) { return a.localeCompare(b); });
        vm.expenditureDepartmentOptions = reportDepartmentOptions();
        vm.dimensionExpenditureRows = Object.keys(dimensions).map(function (key) {
          var row = dimensions[key];
          row.platformSummary = row.platforms.join(", ");
          row.departmentSummary = row.departments.join(", ");
          row.projectCount = row.projectIds.length;
          return row;
        }).sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); });
        vm.departmentProjectRows = Object.keys(departmentProjects).map(function (key) { return departmentProjects[key]; }).sort(function (a, b) { return b.total - a.total || a.projectName.localeCompare(b.projectName); });
        vm.expenditureSummary = summary;
      };
      vm.filterExpenditureDepartment = function (department) {
        vm.expenditureDepartmentFilter = department || undefined;
        vm.updateExpenditureReport();
      };
      vm.openExpenditureProject = function (row) {
        var project = row && (vm.projects || []).filter(function (item) { return Number(item.projectId) === Number(row.projectId); })[0];
        if (project) vm.openReportProjectDetails(project);
      };
      vm.vendorSpendReady = function () {
        return vm.demo || (vm.approvalMonitorLoaded && vm.vendor360LinesLoaded && vm.vendorInvoicesLoaded && !vm.approvalMonitorError && !vm.vendor360LineError && !vm.vendorInvoiceError);
      };
      vm.vendorSpendError = function () {
        return vm.approvalMonitorError || vm.vendor360LineError || vm.vendorInvoiceError;
      };
      vm.updateVendorSpendView = function (keepPage) {
        var rows = buildVendorSpendRows();
        vm.vendorSpendRows = rows;
        vm.vendorSpendSummary = rows.reduce(function (summary, vendor) {
          summary.vendorCount++;
          summary.awarded += vendor.awarded;
          summary.utilized += vendor.utilized;
          summary.outstanding += vendor.outstanding;
          summary.pendingValue += vendor.pendingValue;
          if (vendor.pendingCount) summary.vendorsWithPending++;
          return summary;
        }, { vendorCount: 0, awarded: 0, utilized: 0, outstanding: 0, pendingValue: 0, vendorsWithPending: 0 });
        var query = vendorKey(vm.vendorSpendSearch);
        var sortKey = vm.vendorSort.key;
        var direction = vm.vendorSort.desc ? -1 : 1;
        var filtered = rows.filter(function (vendor) {
          return (!query || vendor.key.indexOf(query) >= 0) && (vm.vendorPendingFilter !== "pending" || vendor.pendingCount > 0);
        }).sort(function (a, b) {
          var left = sortKey === "name" ? a.name.toLowerCase() : sortKey === "oldest" ? (a.oldest ? a.oldest.days : -1) : a[sortKey];
          var right = sortKey === "name" ? b.name.toLowerCase() : sortKey === "oldest" ? (b.oldest ? b.oldest.days : -1) : b[sortKey];
          return (left < right ? -1 : left > right ? 1 : 0) * direction || a.rank - b.rank;
        });
        vm.vendorSpendFilteredCount = filtered.length;
        vm.vendorSpendPageCount = Math.max(1, Math.ceil(filtered.length / vm.vendorSpendPageSize));
        if (!keepPage || vm.vendorSpendPage > vm.vendorSpendPageCount) vm.vendorSpendPage = 1;
        var start = (vm.vendorSpendPage - 1) * vm.vendorSpendPageSize;
        vm.visibleVendorSpendRows = filtered.slice(start, start + vm.vendorSpendPageSize);
        refreshVendor360();
        vm.updateVendor360View(true);
      };
      vm.sortVendorSpend = function (key) {
        vm.vendorSort = { key: key, desc: vm.vendorSort.key === key ? !vm.vendorSort.desc : key !== "name" && key !== "rank" };
        vm.updateVendorSpendView();
        redraw();
      };
      vm.vendorSortState = function (key) {
        if (vm.vendorSort.key !== key) return "none";
        return vm.vendorSort.desc ? "descending" : "ascending";
      };
      vm.changeVendorSpendPage = function (page) { vm.vendorSpendPage = Math.max(1, Math.min(vm.vendorSpendPageCount, page)); vm.updateVendorSpendView(true); redraw(); };
      function refreshVendor360() {
        var vendor = vm.selectedVendorKey ? vm.vendorSpendRows.filter(function (row) { return row.key === vm.selectedVendorKey; })[0] : null;
        if (!vendor) { vm.vendor360 = vm.selectedVendorKey ? { missing: true } : null; return; }
        vm.vendor360 = {
          vendor: vendor,
          projects: vendor.projects.slice().sort(function (a, b) { return b.awarded - a.awarded; }),
          cams: vendor.lines,
          pendingCams: vendor.lines.filter(function (entry) { return entry.camPending; }),
          pendingLpos: vendor.lines.filter(function (entry) { return entry.lpoPending; }),
          lpos: vendor.lines.filter(function (entry) { return entry.isLpo; }),
          invoices: vendor.invoices,
          pendingInvoices: vendor.invoices.filter(function (item) { return item.isPending; }),
          contracts: vendor.lines.filter(function (entry) { return entry.isActiveContract; }),
        };
      }
      vm.openVendor360 = function (vendor) {
        if (!vendor) return;
        vm.tab = "reports";
        vm.reportSection = "vendor";
        closeNavigationAfterSelection();
        vm.selectedVendorKey = vendor.key;
        vm.vendor360Tab = "projects";
        vm.vendor360Search = "";
        vm.vendor360Page = 1;
        saveBrowserNavigation(false);
        refreshVendor360();
        vm.updateVendor360View();
        redraw();
        scrollToReportElement("vendor-spend");
      };
      vm.closeVendor360 = function () {
        vm.selectedVendorKey = "";
        vm.vendor360 = null;
        saveBrowserNavigation(true);
        redraw();
        scrollToReportElement("vendor-spend");
      };
      vm.setVendor360Tab = function (tab) {
        vm.vendor360Tab = tab;
        vm.vendor360Search = "";
        vm.vendor360Page = 1;
        vm.updateVendor360View();
        redraw();
      };
      vm.updateVendor360View = function (keepPage) {
        if (!vm.vendor360 || !vm.vendor360.vendor) {
          vm.visibleVendor360Rows = [];
          vm.vendor360FilteredCount = 0;
          vm.vendor360PageCount = 1;
          return;
        }
        var source = vm.vendor360[vm.vendor360Tab] || [];
        var query = vendorKey(vm.vendor360Search);
        var sortKey = vm.vendor360SortKey;
        var direction = vm.vendor360SortDesc ? -1 : 1;
        var filtered = source.filter(function (item) {
          var entry = item.entry || null;
          var project = item.project || (entry && entry.project);
          var line = item.line || (entry && entry.line);
          var invoice = item.invoice || null;
          var searchValue = [vm.vendor360.vendor.name, project && vm.projectDisplayId(project), project && project.projectName, project && project.budgetSource, project && vm.projectPlatformName(project), project && vm.projectPlatformDepartment(project), line && line.petReference, line && line.petCode, line && line.vendor, line && line.justification, line && line.camId, line && line.camStatus, line && line.lpoRequest, line && line.lpoStatus, invoice && invoice.invoiceNumber, invoice && invoice.invoiceStatus].join(" ").toLowerCase();
          return !query || searchValue.indexOf(query) >= 0;
        }).sort(function (a, b) {
          function sortValue(item) {
            var entry = item.entry || null;
            var project = item.project || (entry && entry.project);
            var line = item.line || (entry && entry.line);
            var invoice = item.invoice || null;
            if (sortKey === "amount") return Number(item.awarded != null ? item.awarded : item.amount) || 0;
            if (sortKey === "status") return String(invoice && invoice.invoiceStatus || line && (line.lpoStatus || line.camStatus) || "").toLowerCase();
            if (sortKey === "age") return Number(item.days != null ? item.days : vm.vendor360Tab === "pendingLpos" || vm.vendor360Tab === "lpos" ? item.lpoPendingDays : item.camPendingDays) || 0;
            return String(project && project.projectName || "").toLowerCase();
          }
          var left = sortValue(a);
          var right = sortValue(b);
          return (left < right ? -1 : left > right ? 1 : 0) * direction;
        });
        vm.vendor360FilteredCount = filtered.length;
        vm.vendor360PageCount = Math.max(1, Math.ceil(filtered.length / vm.vendor360PageSize));
        if (!keepPage || vm.vendor360Page > vm.vendor360PageCount) vm.vendor360Page = 1;
        var start = (vm.vendor360Page - 1) * vm.vendor360PageSize;
        vm.visibleVendor360Rows = filtered.slice(start, start + vm.vendor360PageSize);
      };
      vm.sortVendor360 = function (key) {
        vm.vendor360SortDesc = vm.vendor360SortKey === key ? !vm.vendor360SortDesc : false;
        vm.vendor360SortKey = key;
        vm.updateVendor360View();
        redraw();
      };
      vm.changeVendor360Page = function (page) {
        vm.vendor360Page = Math.max(1, Math.min(vm.vendor360PageCount, page));
        vm.updateVendor360View(true);
        redraw();
      };
      vm.editVendorLine = function (entry) {
        if (entry) vm.editApprovalMonitorLine({ project: entry.project, line: entry.line });
      };
      vm.openVendorInvoice = function (item) {
        if (!item) return;
        var entry = item.entry;
        if (entry.directContract) { vm.openContractInvoice(entry.project, item.invoice); return; }
        function openLine() {
          var pet = projectPetById(entry.project, entry.line.petId);
          var line = pet && (pet.budgetLines || []).filter(function (candidate) { return Number(candidate.budgetLineId) === Number(entry.line.budgetLineId); })[0];
          if (!line) { noticeError("This invoice is no longer available. Refresh to see the latest records."); return; }
          vm.openInvoiceView(line);
        }
        if (!vm.demo) return refreshProjectPets(entry.project.projectId, false, true).then(openLine);
        openLine();
      };
      function loadVendorInvoices() {
        return $http.get("api/portfolio/vendor-invoices", { params: { allStatuses: true, _: Date.now() } }).then(function (response) {
          vm.vendorInvoiceSource = angular.isArray(response.data) ? response.data : [];
          vm.vendorInvoiceError = "";
        }, function (response) {
          vm.vendorInvoiceSource = [];
          vm.vendorInvoiceError = responseMessage(response, "Unable to load vendor invoices.");
        }).then(function () {
          vm.vendorInvoicesLoaded = true;
        });
      }
      function loadVendor360Lines() {
        return $http.get("api/portfolio/approval-monitoring", { params: { allStatuses: true, _: Date.now() } }).then(function (response) {
          vm.vendor360LineSource = angular.isArray(response.data) ? response.data : [];
          vm.vendor360LineError = "";
        }, function (response) {
          vm.vendor360LineSource = [];
          vm.vendor360LineError = responseMessage(response, "Unable to load vendor history.");
        }).then(function () {
          vm.vendor360LinesLoaded = true;
        });
      }
      function projectHasStatus(project, pets, status) {
        if (!status) return true;
        if (sameStatus(status, "Draft") && sameStatus(project && project.status, "Draft")) return true;
        if (sameStatus(status, "Active")) return projectIsActive(project);
        if (sameStatus(status, "Registered")) return sameStatus(project && project.status, status);
        if ((pets || []).some(function (pet) { return sameStatus(pet.status, status); })) return true;
        if (sameStatus(status, "Approved")) return Number(project && project.approvedPetCount) > 0;
        if (sameStatus(status, "Pending Review")) return Number(project && project.pendingReviewPetCount) > 0;
        if (sameStatus(status, "Pending Approval")) return Number(project && project.pendingApprovalPetCount) > 0;
        if (sameStatus(status, "Rejected")) return Number(project && project.rejectedPetCount) > 0;
        if (sameStatus(status, "Sent Back")) return Number(project && project.sentBackPetCount) > 0;
        return false;
      }
      function createdByCurrentUser(record) {
        var currentEmail = (vm.session && vm.session.email || "").trim().toLowerCase();
        return !!currentEmail && String(record && record.createdBy || "").trim().toLowerCase() === currentEmail;
      }
      function spendItemCreatedByCurrentUser(item, pet) {
        if (createdByCurrentUser(item)) return true;
        return !String(item && item.createdBy || "").trim() && createdByCurrentUser(pet);
      }
      function projectRequestorMatchesCurrentUser(project) {
        var currentEmail = (vm.session && vm.session.email || "").trim().toLowerCase();
        var currentName = (vm.session && vm.session.displayName || "").trim().toLowerCase();
        return (project.requestorEmail || "").trim().toLowerCase() === currentEmail || (project.requestorName || "").trim().toLowerCase() === currentName;
      }
      function projectHasCurrentUserCreatedRecord(project) {
        if (projectRequestorMatchesCurrentUser(project) || project.hasMyCreatedRecord === true || project.hasMyCreatedRecord === 1) return true;
        return (project.pets || []).some(function (pet) {
          return createdByCurrentUser(pet) || (pet.spendItems || []).some(function (item) { return spendItemCreatedByCurrentUser(item, pet); });
        }) || (project.budgetLines || []).some(function (line) {
          return createdByCurrentUser(line) || (line.invoices || []).some(createdByCurrentUser);
        });
      }
      vm.visiblePets = function (project) {
        return (project && project.pets || []).filter(function (pet) {
          return vm.viewFilter !== "my" || createdByCurrentUser(pet) || (pet.spendItems || []).some(function (item) { return spendItemCreatedByCurrentUser(item, pet); });
        });
      };
      vm.visibleSpendItems = function (pet) {
        return (pet && pet.spendItems || []).filter(function (item) {
          return vm.viewFilter !== "my" || spendItemCreatedByCurrentUser(item, pet);
        });
      };
      vm.visibleBudgetLines = function (project) {
        return (project && project.budgetLines || []).filter(function (line) {
          return vm.viewFilter !== "my" || createdByCurrentUser(line) || (line.invoices || []).some(createdByCurrentUser);
        });
      };
      vm.visibleInvoices = function (line) {
        return (line && line.invoices || vm.invoices || []).filter(function (invoice) {
          return vm.viewFilter !== "my" || createdByCurrentUser(invoice);
        });
      };
      vm.updateView = function (keepPage) {
        if (vm.isApproverOnly()) {
          if (vm.viewFilter === "pendingReview") vm.viewFilter = "all";
          if (sameStatus(vm.statusFilter, "Pending Review")) vm.statusFilter = "";
        }
        var query = String(vm.search || "").trim().toLowerCase();
        var currentEmail = (vm.session && vm.session.email || "").toLowerCase();
        var contractsPage = vm.tab === "opexContracts";
        var filtered = vm.projects.filter(function (p) {
          var isContract = vm.isOpexContract(p);
          if (contractsPage !== isContract) return false;
          var pets = p.pets || [];
          var statusMatch = projectHasStatus(p, pets, vm.statusFilter);
          var isMine = projectRequestorMatchesCurrentUser(p);
          var viewMatch = contractsPage || vm.viewFilter === "all" ||
            (vm.viewFilter === "opexContract" && vm.isOpexContract(p)) ||
            (vm.viewFilter === "my" && (projectHasCurrentUserCreatedRecord(p) || !!p.hasMyPendingAssignment)) ||
            (vm.viewFilter === "jira" && !!p.jiraKey) ||
            (vm.viewFilter === "nonJira" && !p.jiraKey) ||
            (vm.viewFilter === "pendingReview" && pets.some(function (pet) { return pet.status === "Pending Review"; })) ||
            (vm.viewFilter === "pendingApproval" && pets.some(function (pet) { return pet.status === "Pending Approval"; })) ||
            (vm.viewFilter === "approved" && (p.hasMyApprovedPet === true || Number(p.hasMyApprovedPet) === 1 || p.HasMyApprovedPet === true || Number(p.HasMyApprovedPet) === 1 || pets.some(function (pet) { return sameStatus(pet.status, "Approved") && (isMine || createdByCurrentUser(pet) || sameEmail(pet.approverEmail, currentEmail)); }))) ||
            (vm.viewFilter === "reviewed" && (p.hasMyReviewedPet === true || Number(p.hasMyReviewedPet) === 1 || p.HasMyReviewedPet === true || Number(p.HasMyReviewedPet) === 1 || pets.some(function (pet) { return !!pet.reviewedUtc && (pet.reviewerEmail || "").toLowerCase() === currentEmail; })));
          return (
            viewMatch &&
            statusMatch &&
            (contractsPage ? (!vm.contractYearFilter || p.contractYear === vm.contractYearFilter) : true) &&
            (!query || [
                vm.projectDisplayId(p),
                p.projectName,
                p.projectType,
                p.accountableExecLead,
                p.smeLead,
                p.projectManager,
                p.requestorName,
                p.requestorEmail,
                p.platformName,
                p.vendorName,
                p.contractNumber,
                p.contractYear,
              ]
              .map(function (value) { return String(value == null ? "" : value).trim().toLowerCase(); })
              .join(" ")
              .indexOf(query) >= 0)
          );
        });
        vm.contractYearOptions = (vm.projects || []).filter(vm.isOpexContract).map(function (project) { return project.contractYear; }).filter(function (year, index, years) { return year && years.indexOf(year) === index; }).sort().reverse();
        vm.filteredCount = filtered.length;
        vm.pageCount = Math.max(1, Math.ceil((contractsPage ? 0 : filtered.length) / vm.pageSize));
        if (!keepPage || vm.page > vm.pageCount) vm.page = 1;
        var start = (vm.page - 1) * vm.pageSize;
        vm.visibleProjects = contractsPage ? [] : filtered.slice(start, start + vm.pageSize);
        vm.visibleOpexContracts = contractsPage ? filtered : [];
        vm.projectGroups = contractsPage
          ? [{ key: "opexContracts", projects: vm.visibleOpexContracts }]
          : [{ key: "projects", projects: vm.visibleProjects }];
        vm.visibleNonProjectOpex = (vm.nonProjectOpex || []).filter(function (row) {
          return !query || [row.initiative, row.platform, row.lineItem, row.opexReference, row.vendor, row.createdBy]
            .join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.approvalItems = buildApprovalItems();
        vm.updateApprovalView(keepPage);
        vm.updateBudgetView(keepPage);
        vm.updateCurrencyView(keepPage);
        vm.updateVendorView(keepPage);
        vm.updatePlatformView(keepPage);
        vm.updateGlView(keepPage);
        vm.updateReportView();
        vm.updateReportProjectView(keepPage);
        vm.updateApprovalMonitorView(keepPage);
        vm.updateVendorSpendView(keepPage);
        redraw();
      };
      vm.changePage = function (page) { vm.page = Math.max(1, Math.min(vm.pageCount, page)); vm.updateView(true); redraw(); };
      vm.changeApprovalPage = function (page) { vm.approvalPage = Math.max(1, Math.min(vm.approvalPageCount, page)); vm.updateApprovalView(true); redraw(); };
      vm.changeBudgetPage = function (page) { vm.budgetPage = Math.max(1, Math.min(vm.budgetPageCount, page)); vm.updateBudgetView(true); redraw(); };
      vm.changeCurrencyPage = function (page) { vm.currencyPage = Math.max(1, Math.min(vm.currencyPageCount, page)); vm.updateCurrencyView(true); redraw(); };
      vm.changeVendorPage = function (page) { vm.vendorPage = Math.max(1, Math.min(vm.vendorPageCount, page)); vm.updateVendorView(true); redraw(); };
      vm.changePlatformPage = function (page) { vm.platformPage = Math.max(1, Math.min(vm.platformPageCount, page)); vm.updatePlatformView(true); redraw(); };
      vm.changeGlPage = function (page) { vm.glPage = Math.max(1, Math.min(vm.glPageCount, page)); vm.updateGlView(true); redraw(); };
      vm.changeReportProjectPage = function (page) { vm.reportProjectPage = Math.max(1, Math.min(vm.reportProjectPageCount, page)); vm.updateReportProjectView(true); redraw(); };
      vm.changeRolePage = function (page) { vm.rolePage = Math.max(1, Math.min(vm.rolePageCount, page)); vm.updateRoleView(true); redraw(); };
      function buildApprovalItems() {
        var result = [];
        var canReview = vm.hasRole("Reviewer");
        var canApprove = vm.hasRole("Approver");
        vm.projects.forEach(function (p) {
          if (vm.isOpexContract(p)) return;
          var reviewPets = [];
          var approvePets = [];
          p.pets.forEach(function (pet) {
            if (pet.status === "Pending Review" && (canReview ? vm.isReviewerForPet(p, pet) : !!delegatorFor(p, pet, true))) reviewPets.push(pet);
            if (pet.status === "Pending Approval" && (canApprove ? vm.isApproverForPet(p, pet) : !!delegatorFor(p, pet, false))) approvePets.push(pet);
          });
          if (reviewPets.length) result.push({ project: p, pet: reviewPets[0], pets: reviewPets, petCount: reviewPets.length, requestedAmount: reviewPets.reduce(function (total, pet) { return total + (Number(pet.requestedAmount) || 0); }, 0), stage: "review", action: "Review" });
          if (approvePets.length) result.push({ project: p, pet: approvePets[0], pets: approvePets, petCount: approvePets.length, requestedAmount: approvePets.reduce(function (total, pet) { return total + (Number(pet.requestedAmount) || 0); }, 0), stage: "approve", action: "Approve" });
        });
        return result;
      }
      vm.updateApprovalView = function (keepPage) {
        var query = (vm.approvalSearch || "").toLowerCase();
        var filtered = (vm.approvalItems || []).filter(function (item) {
          return !query || [item.project.projectCode, item.project.jiraKey, item.project.projectName, item.project.projectType, (item.pets || []).map(function (pet) { return pet.code; }).join(" "), item.pet.status, item.project.budgetSource, item.project.requestorEmail, item.project.requestorName, item.pet.reviewerEmail, item.pet.approverEmail].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.approvalFilteredCount = filtered.length;
        vm.approvalPageCount = Math.max(1, Math.ceil(filtered.length / vm.approvalPageSize));
        if (!keepPage || vm.approvalPage > vm.approvalPageCount) vm.approvalPage = 1;
        var start = (vm.approvalPage - 1) * vm.approvalPageSize;
        vm.visibleApprovalItems = filtered.slice(start, start + vm.approvalPageSize);
      };
      function approvalSelectionKey(item) { return item && item.pet ? String(item.pet.petId) : ""; }
      vm.isApprovalSelected = function (item) { return !!vm.approvalSelection[approvalSelectionKey(item)]; };
      vm.toggleApprovalSelection = function (item) {
        var key = approvalSelectionKey(item);
        if (!key) return;
        if (vm.approvalSelection[key]) delete vm.approvalSelection[key];
        else vm.approvalSelection[key] = item.stage;
      };
      vm.selectedApprovalItems = function (stage) {
        return (vm.approvalItems || []).filter(function (item) {
          return vm.approvalSelection[approvalSelectionKey(item)] && (!stage || item.stage === stage);
        });
      };
      vm.selectedApprovalCount = function (stage) { return vm.selectedApprovalItems(stage).length; };
      vm.clearApprovalSelection = function () { vm.approvalSelection = {}; };
      function canSelectDecisionPet(project, pet, stage) {
        if (!project || !pet) return false;
        if (stage === "review") return pet.status === "Pending Review" && vm.isReviewerForPet(project, pet);
        return pet.status === "Pending Approval" && vm.isApproverForPet(project, pet);
      }
      function decisionSelectionKey(pet) { return pet ? String(pet.petId) : ""; }
      function rebuildBulkDecisionItems(stage) {
        var decisionStage = stage || (vm.modal && vm.modal.stage);
        vm.bulkDecisionItems = (vm.decisionPetRows || []).filter(function (item) {
          return vm.decisionSelection[decisionSelectionKey(item.pet)] && canSelectDecisionPet(item.project, item.pet, decisionStage);
        });
        if (vm.form) {
          vm.form.requestedAmount = vm.bulkDecisionItems.reduce(function (total, item) { return total + (Number(item.pet.requestedAmount) || 0); }, 0);
          vm.form.code = vm.bulkDecisionItems.length + " PET" + (vm.bulkDecisionItems.length === 1 ? "" : "s") + " selected";
        }
      }
      function buildDecisionPetRows(project, selectedPet, stage) {
        vm.decisionSelection = {};
        vm.decisionPetRows = ((project && project.pets) || []).map(function (pet) {
          if (selectedPet && pet.petId === selectedPet.petId && canSelectDecisionPet(project, pet, stage)) vm.decisionSelection[decisionSelectionKey(pet)] = true;
          return { project: project, pet: pet };
        });
        rebuildBulkDecisionItems(stage);
      }
      vm.canSelectDecisionPet = function (item) { return item && canSelectDecisionPet(item.project, item.pet, vm.modal && vm.modal.stage); };
      vm.isDecisionPetSelected = function (item) { return !!vm.decisionSelection[decisionSelectionKey(item && item.pet)]; };
      vm.toggleDecisionPet = function (item) {
        if (!vm.canSelectDecisionPet(item)) return;
        var key = decisionSelectionKey(item.pet);
        if (vm.decisionSelection[key]) delete vm.decisionSelection[key];
        else vm.decisionSelection[key] = true;
        rebuildBulkDecisionItems();
      };
      function decisionSelectableItems() {
        return (vm.decisionPetRows || []).filter(function (item) { return vm.canSelectDecisionPet(item); });
      }
      vm.decisionSelectableCount = function () { return decisionSelectableItems().length; };
      vm.allDecisionPetsSelected = function () {
        var items = decisionSelectableItems();
        return !!items.length && items.every(function (item) { return vm.isDecisionPetSelected(item); });
      };
      vm.toggleAllDecisionPets = function () {
        var items = decisionSelectableItems();
        if (!items.length) return;
        var selectAll = !vm.allDecisionPetsSelected();
        items.forEach(function (item) {
          var key = decisionSelectionKey(item.pet);
          if (selectAll) vm.decisionSelection[key] = true;
          else delete vm.decisionSelection[key];
        });
        rebuildBulkDecisionItems();
      };
      vm.selectedDecisionCount = function () { return vm.bulkDecisionItems.length; };
      vm.updateBudgetView = function (keepPage) {
        var query = (vm.budgetSearch || "").toLowerCase();
        var filtered = (vm.budgets || []).filter(function (budget) {
          return !query || [budget.budgetType, budget.externalId, budget.description].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.budgetFilteredCount = filtered.length;
        vm.budgetPageCount = Math.max(1, Math.ceil(filtered.length / vm.budgetPageSize));
        if (!keepPage || vm.budgetPage > vm.budgetPageCount) vm.budgetPage = 1;
        var start = (vm.budgetPage - 1) * vm.budgetPageSize;
        vm.visibleBudgets = filtered.slice(start, start + vm.budgetPageSize);
      };
      vm.updateCurrencyView = function (keepPage) {
        var query = (vm.currencySearch || "").toLowerCase();
        var filtered = (vm.currencies || []).filter(function (currency) {
          return !query || [currency.code, currency.name, currency.rateToLocal, currency.isActive ? "active" : "inactive"].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.currencyFilteredCount = filtered.length;
        vm.currencyPageCount = Math.max(1, Math.ceil(filtered.length / vm.currencyPageSize));
        if (!keepPage || vm.currencyPage > vm.currencyPageCount) vm.currencyPage = 1;
        var start = (vm.currencyPage - 1) * vm.currencyPageSize;
        vm.visibleCurrencies = filtered.slice(start, start + vm.currencyPageSize);
      };
      vm.updateVendorView = function (keepPage) {
        var query = (vm.vendorSearch || "").toLowerCase();
        var filtered = (vm.vendors || []).filter(function (vendor) {
          return !query || [vendor.name, vendor.isActive ? "active" : "inactive"].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.vendorFilteredCount = filtered.length;
        vm.vendorPageCount = Math.max(1, Math.ceil(filtered.length / vm.vendorPageSize));
        if (!keepPage || vm.vendorPage > vm.vendorPageCount) vm.vendorPage = 1;
        var start = (vm.vendorPage - 1) * vm.vendorPageSize;
        vm.visibleVendors = filtered.slice(start, start + vm.vendorPageSize);
      };
      vm.updatePlatformView = function (keepPage) {
        var query = (vm.platformSearch || "").toLowerCase();
        var filtered = (vm.platforms || []).filter(function (platform) {
          return !query || [platform.name, platform.description, platform.department, vm.departmentDisplayName(platform.department), platform.isActive ? "active" : "inactive"].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.platformFilteredCount = filtered.length;
        vm.platformPageCount = Math.max(1, Math.ceil(filtered.length / vm.platformPageSize));
        if (!keepPage || vm.platformPage > vm.platformPageCount) vm.platformPage = 1;
        var start = (vm.platformPage - 1) * vm.platformPageSize;
        vm.visiblePlatforms = filtered.slice(start, start + vm.platformPageSize);
        redraw();
      };
      vm.updateGlView = function (keepPage) {
        var query = (vm.glSearch || "").toLowerCase();
        var filtered = (vm.glFunds || []).filter(function (gl) {
          return !query || [gl.glNumber, gl.glName, gl.fundAmount, gl.availableBalance, gl.isActive ? "active" : "inactive"].join(" ").toLowerCase().indexOf(query) >= 0;
        });
        vm.glFilteredCount = filtered.length;
        vm.glPageCount = Math.max(1, Math.ceil(filtered.length / vm.glPageSize));
        if (!keepPage || vm.glPage > vm.glPageCount) vm.glPage = 1;
        var start = (vm.glPage - 1) * vm.glPageSize;
        vm.visibleGlFunds = filtered.slice(start, start + vm.glPageSize);
      };
      vm.updateRoleView = function (keepPage) {
        var query = (vm.roleSearch || "").toLowerCase();
        vm.roleSummary = { reviewer: 0, approver: 0, admin: 0 };
        (vm.roleUsers || []).forEach(function (user) {
          if (user.elevatedRole === "Reviewer") vm.roleSummary.reviewer++;
          if (user.elevatedRole === "Approver") vm.roleSummary.approver++;
          if (user.elevatedRole === "Admin") vm.roleSummary.admin++;
        });
        var filtered = (vm.roleUsers || []).filter(function (user) {
          var queryMatch = !query || [user.displayName, user.email, user.roleList, user.elevatedRole, user.elevatedRole === "Admin" ? "Master" : "", user.isActive ? "active" : "inactive", user.portalAccess ? "portal enabled" : "portal disabled"].join(" ").toLowerCase().indexOf(query) >= 0;
          var roleMatch = !vm.roleFilter || user.elevatedRole === vm.roleFilter || (vm.roleFilter === "Requestor" && !user.elevatedRole);
          var statusMatch = !vm.roleStatusFilter || (vm.roleStatusFilter === "active" && user.isActive) || (vm.roleStatusFilter === "inactive" && !user.isActive);
          return queryMatch && roleMatch && statusMatch;
        });
        var sortKey = vm.roleSort.key;
        filtered.sort(function (left, right) {
          var leftValue = sortKey === "roles" ? left.roleList : left[sortKey];
          var rightValue = sortKey === "roles" ? right.roleList : right[sortKey];
          if (typeof leftValue === "boolean") return (leftValue === rightValue ? 0 : leftValue ? -1 : 1) * (vm.roleSort.desc ? -1 : 1);
          return String(leftValue || "").localeCompare(String(rightValue || ""), undefined, { sensitivity: "base" }) * (vm.roleSort.desc ? -1 : 1);
        });
        vm.roleFilteredCount = filtered.length;
        vm.rolePageCount = Math.max(1, Math.ceil(filtered.length / vm.rolePageSize));
        if (!keepPage || vm.rolePage > vm.rolePageCount) vm.rolePage = 1;
        var start = (vm.rolePage - 1) * vm.rolePageSize;
        vm.visibleRoleUsers = filtered.slice(start, start + vm.rolePageSize);
        redraw();
      };
      vm.sortRoleUsers = function (key) {
        if (vm.roleSort.key === key) vm.roleSort.desc = !vm.roleSort.desc;
        else vm.roleSort = { key: key, desc: false };
        vm.updateRoleView(true);
      };
      function prepareProjects() {
        if (vm.demo) vm.budgetUsage = [];
        vm.projects.forEach(function (project) {
          normalizeProjectSizing(project);
          if (typeof project.petsLoaded === "undefined") project.petsLoaded = angular.isArray(project.pets);
          project.pets = project.pets || [];
          project.budgetLines = project.budgetLines || [];
          project.invoices = project.invoices || [];
          project.petCount = project.petsLoaded ? project.pets.length : Number(project.petCount) || 0;
          project.approvedPetCount = project.petsLoaded ? project.pets.filter(function (pet) { return pet.status === "Approved"; }).length : Number(project.approvedPetCount) || 0;
          project.pendingReviewPetCount = project.petsLoaded ? project.pets.filter(function (pet) { return pet.status === "Pending Review"; }).length : Number(project.pendingReviewPetCount) || 0;
          project.pendingApprovalPetCount = project.petsLoaded ? project.pets.filter(function (pet) { return pet.status === "Pending Approval"; }).length : Number(project.pendingApprovalPetCount) || 0;
          project.rejectedPetCount = project.petsLoaded ? project.pets.filter(function (pet) { return pet.status === "Rejected"; }).length : Number(project.rejectedPetCount) || 0;
          project.sentBackPetCount = project.petsLoaded ? project.pets.filter(function (pet) { return pet.status === "Sent Back"; }).length : Number(project.sentBackPetCount) || 0;
          project.spendRequestCount = Number(project.spendRequestCount) || 0;
          project.budgetLineCount = Number(project.budgetLineCount) || 0;
          project.invoiceCount = Number(project.invoiceCount) || 0;
          if (!project.petsLoaded) {
            project.budgetLineUtilization = budgetLineUtilizationSummary(project);
            return;
          }
          project.spendRequestCount = 0;
          project.budgetLineCount = 0;
          project.invoiceCount = project.invoices.length;
          project.budgetLines = [];
          project.pets.forEach(function (pet) {
            pet.spendItems = pet.spendItems || [];
            pet.budgetLines = pet.budgetLines || [];
            if (pet.spendItems.length) pet.requestedAmount = vm.petFinalAed(pet);
            project.spendRequestCount += pet.spendItems.length;
            project.budgetLineCount += pet.budgetLines.length;
            pet.budgetLines.forEach(function (line) { line.invoices = line.invoices || []; line.petCode = pet.code; project.budgetLines.push(line); project.invoiceCount += line.invoices.length; });
            if (vm.demo && pet.status === "Approved") vm.budgetUsage.push({ budgetType: project.budgetType, budgetSource: project.budgetSource, projectId: project.projectId, projectName: project.projectName, petCode: pet.code, petStatus: pet.status, amount: pet.requestedAmount });
          });
          project.budgetLineUtilization = budgetLineUtilizationSummary(project);
        });
      }
      function budgetLineUtilizationSummary(project) {
        var summary = { total: 0, budgetSource: 0, glTotals: [] };
        var glAmounts = {};
        var pets = project && project.pets || [];
        (project && project.budgetLines || []).forEach(function (line) {
          var pet = pets.filter(function (item) { return String(item.petId || item.PetId) === String(line.petId || line.PetId); })[0];
          var petStatus = pet && (pet.status || pet.Status);
          var lineStatus = line.status || line.Status;
          var camStatus = line.camStatus || line.CamStatus;
          if (pet && !sameStatus(petStatus, "Approved")) return;
          if (sameStatus(lineStatus, "Draft") || sameStatus(petStatus, "Rejected") || sameStatus(petStatus, "Cancelled") || sameStatus(camStatus, "Rejected") || sameStatus(camStatus, "Cancelled")) return;
          var cost = parseNumericInput(line.cost != null ? line.cost : line.Cost);
          var glNumber = String(line.glNumber || line.GlNumber || "").trim();
          summary.total += cost;
          if (!glNumber) {
            summary.budgetSource += cost;
            return;
          }
          var glKey = glNumber.toUpperCase();
          if (!glAmounts[glKey]) glAmounts[glKey] = { glNumber: glNumber, amount: 0 };
          glAmounts[glKey].amount += cost;
        });
        summary.glTotals = Object.keys(glAmounts).map(function (glKey) { return glAmounts[glKey]; });
        return summary;
      }
      vm.petForBudgetLine = function (project, line) {
        return ((project && project.pets) || []).filter(function (pet) { return pet.petId === line.petId; })[0];
      };
      function projectPetById(project, petId) {
        var id = Number(petId);
        return ((project && project.pets) || []).filter(function (pet) { return Number(pet.petId) === id; })[0];
      }
      vm.canExpandProject = function (project) {
        return !!project && ((project.petsLoaded && project.pets && project.pets.length) || Number(project.petCount) > 0 || Number(project.spendRequestCount) > 0 || Number(project.budgetLineCount) > 0 || Number(project.invoiceCount) > 0);
      };
      vm.toggleProject = function (project) {
        if (project.expanded) { project.expanded = false; redraw(); return; }
        if (project.petsLoaded || vm.demo) { project.expanded = true; redraw(); return; }
        loadProjectPets(project, true);
      };
      function loadProjectPets(project, expandRegardless, keepExpandedState) {
        project.loading = true;
        return $http.get("api/portfolio/projects/" + project.projectId).then(function (response) {
          var data = response.data;
          if (data.project) angular.extend(project, normalizeProjectSizing(data.project));
          project.pets = data.pets || [];
          project.invoices = (data.invoices || []).filter(function (invoice) { return Number(invoice.projectId) === Number(project.projectId); });
          project.invoices.forEach(function (invoice) { invoice.attachments = (data.attachments || []).filter(function (attachment) { return Number(attachment.entityId) === Number(invoice.invoiceId) && String(attachment.entityType || "").toLowerCase() === "invoicedocument"; }); });
          var budgetLineAttachmentTypes = budgetLineDocumentEntityTypes();
          project.pets.forEach(function (pet) {
            pet.spendItems = (data.spendItems || []).filter(function (item) { return item.petId === pet.petId; }).map(normalizeSpendItem);
            pet.budgetLines = (data.budgetLines || []).filter(function (line) { return line.petId === pet.petId; });
            pet.budgetLines.forEach(function (line) {
              line.invoices = (data.invoices || []).filter(function (invoice) { return invoice.budgetLineId === line.budgetLineId; });
              line.attachments = (data.attachments || []).filter(function (attachment) { return Number(attachment.entityId) === Number(line.budgetLineId) && budgetLineAttachmentTypes.indexOf(String(attachment.entityType || "").toLowerCase()) >= 0; });
              line.invoices.forEach(function (invoice) { invoice.attachments = (data.attachments || []).filter(function (attachment) { return Number(attachment.entityId) === Number(invoice.invoiceId) && String(attachment.entityType || "").toLowerCase() === "invoicedocument"; }); });
            });
          });
          project.petsLoaded = true;
          project.loading = false;
          project.expanded = keepExpandedState ? !!project.expanded : expandRegardless || project.pets.length > 0 || project.invoices.length > 0;
          prepareProjects();
          vm.updateView(true);
          redraw();
        }, function () { project.loading = false; noticeError("Unable to load project details."); });
      }
      vm.openProject = function (project, opexContract) {
        var isOpexContract = project ? vm.isOpexContract(project) : !!opexContract;
        vm.modal = {
          type: "project",
          kicker: isOpexContract ? "OPEX CONTRACT REGISTRATION" : "PROJECT REGISTRATION",
          title: isOpexContract ? (project ? "Edit OPEX Contract" : "Register a new OPEX Contract") : project ? "Edit project" : "Register a new project",
          submit: project ? "Save changes" : isOpexContract ? "Register OPEX Contract" : "Register project",
        };
        vm.form = angular.copy(
          project || {
            isJira: true,
            projectType: isOpexContract ? vm.opexContractType : "Project",
            projectSize: "",
            budgetType: isOpexContract ? "OPEX" : "",
            budgetSourceId: null,
            requiresPet: !isOpexContract,
            contractStatus: isOpexContract ? "Open" : null,
          },
        );
        vm.form.isOpexContract = isOpexContract;
        vm.form.showOpexRequiredErrors = false;
        vm.form.showOpexRegistrationErrors = false;
        vm.form.showOpexDraftRequiredErrors = false;
        vm.form.showProjectSizingError = false;
        vm.form.isDraft = !!(project && sameStatus(project.status, "Draft"));
        if (isOpexContract) {
          vm.form.budgetType = "OPEX";
          vm.form.platformId = vm.form.platformId == null || vm.form.platformId === "" ? null : Number(vm.form.platformId);
          vm.form.vendorId = vm.form.vendorId == null || vm.form.vendorId === "" ? null : Number(vm.form.vendorId);
          loadUserDirectory();
          loadPlatforms(false);
          loadVendors(false);
          if (vm.form.contractStartDate) vm.form.contractStartDate = dateInputValue(vm.form.contractStartDate);
          if (vm.form.contractEndDate) vm.form.contractEndDate = dateInputValue(vm.form.contractEndDate);
        }
        vm.form.isEdit = !!project;
        normalizeProjectSizing(vm.form);
        vm.form.projectSizingScores = parseProjectSizingScores(vm.form.projectSizingScores);
        vm.form.isJira = project ? !!project.jiraKey : !isOpexContract;
        validateProjectRegistration(false);
        redraw();
      };
      vm.opexRequiredFieldMissing = function (field) {
        if (!vm.form || !vm.form.isOpexContract || !vm.form.showOpexRequiredErrors) return false;
        if (field === "projectName") return !String(vm.form.projectName || "").trim();
        if (field === "contractNumber") {
          return (vm.form.showOpexRegistrationErrors || vm.form.showOpexDraftRequiredErrors) && !String(vm.form.contractNumber || "").trim();
        }
        if (!vm.form.showOpexRegistrationErrors) return false;
        if (field === "platform") return !vm.form.platformId;
        if (field === "vendor") return !vm.form.vendorId;
        if (field === "contractStartDate") return !vm.form.contractStartDate;
        if (field === "contractEndDate") return !vm.form.contractEndDate;
        if (field === "contractBudget") return vm.form.contractBudget == null || String(vm.form.contractBudget).trim() === "";
        if (field === "budgetSource") return !vm.form.budgetSourceId;
        return false;
      };
      function normalizedRegistrationValue(value) {
        return String(value || "").trim().toLowerCase();
      }
      function existingProjectRegistration() {
        if (!vm.form) return null;
        var currentProjectId = vm.form.projectId;
        var jiraKey = normalizedRegistrationValue(vm.form.isJira ? vm.form.jiraKey : "");
        var projectName = normalizedRegistrationValue(vm.form.projectName);
        var contractNumber = normalizedRegistrationValue(vm.form.isOpexContract ? vm.form.contractNumber : "");
        if (!jiraKey && !projectName && !contractNumber) return null;
        return (vm.projects || []).filter(function (project) {
          if (!project) return false;
          if (currentProjectId && String(project.projectId) === String(currentProjectId)) return false;
          var existingJiraKey = normalizedRegistrationValue(project.jiraKey);
          var existingProjectName = normalizedRegistrationValue(project.projectName);
          var existingContractNumber = normalizedRegistrationValue(project.contractNumber);
          return vm.form.isOpexContract ? contractNumber && existingContractNumber === contractNumber : (jiraKey && existingJiraKey === jiraKey) || (projectName && existingProjectName === projectName);
        })[0] || null;
      }
      function validateProjectRegistration(showToast) {
        if (!vm.form) return true;
        vm.form.registrationError = existingProjectRegistration() ? "Project Already Registered!" : "";
        if (vm.form.registrationError && showToast) noticeError(vm.form.registrationError);
        return !vm.form.registrationError;
      }
      vm.validateProjectRegistration = validateProjectRegistration;
      vm.pickJira = function () {
        if (vm.form && vm.form.isEdit) return;
        var jira = vm.jira.filter(function (j) {
          return j.jiraKey === vm.form.jiraKey;
        })[0];
        if (!jira) { validateProjectRegistration(true); return; }
        vm.form.projectName = jira.summary;
        vm.form.projectType = vm.form.isOpexContract ? vm.opexContractType : jira.projectType;
        vm.form.accountableExecLead = jira.accountableExecLead;
        vm.form.accountableExec = jira.accountableExec;
        vm.form.smeLead = jira.smeLead;
        vm.form.projectSizingScores = {};
        vm.form.projectSize = "";
        vm.form.budgetType = vm.form.isOpexContract ? "OPEX" : "";
        vm.form.budgetSourceId = null;
        vm.form.projectManager = jira.assignedProjectManager;
        validateProjectRegistration(true);
      };
      vm.openJira = function (project) {
        var jira =
          vm.jira.filter(function (j) {
            return j.jiraKey === project.jiraKey;
          })[0] || project;
        normalizeProjectSizing(project);
        vm.form = angular.extend({}, project, jira, {
          projectName: jira.summary || project.projectName,
          projectSize: project.projectSize || jira.projectSize || jira.size || "",
          projectSizingScores: parseProjectSizingScores(project.projectSizingScores || jira.projectSizingScores || jira.ProjectSizingScores),
        });
        vm.modal = {
          type: "jira",
          kicker: "SYNCHRONIZED JIRA DETAIL",
          title: project.jiraKey || project.projectCode,
        };
        redraw();
      };
      vm.deleteBudgetSource = function (budget) {
        if (!budget || !window.confirm("Delete " + budget.budgetType + " source " + budget.externalId + "?")) return;
        if (vm.demo) {
          vm.budgets = (vm.budgets || []).filter(function (item) { return Number(item.budgetSourceId) !== Number(budget.budgetSourceId); });
          vm.updateBudgetView(true);
          notice("Budget source deleted");
          return;
        }
        $http.delete("api/portfolio/budgets/" + budget.budgetSourceId).then(function () {
          notice("Budget source deleted");
          loadDashboard();
        }, function (response) { noticeError(responseMessage(response, "Unable to delete the budget source.")); });
      };
      vm.openBudgetUsageProject = function (row) {
        var project = (vm.projects || []).filter(function (item) { return item.projectId === row.projectId || item.projectCode === row.projectCode || item.projectName === row.projectName; })[0];
        vm.openJira(project || row);
      };
      function budgetSourceId(value) {
        return value && (value.budgetSourceId || value.BudgetSourceId);
      }
      function budgetUsageValue(row, key) {
        if (!row) return null;
        var upperKey = key.charAt(0).toUpperCase() + key.slice(1);
        return row[key] != null ? row[key] : row[upperKey];
      }
      function budgetUsageRowsForSource(budget) {
        var id = String(budgetSourceId(budget) || "");
        if (!id) return [];
        var sourceRows = (vm.budgetInvoiceUsage || []).filter(function (row) {
          return String(budgetSourceId(row) || "") === id;
        });
        var groups = {};
        var orderedGroups = [];
        sourceRows.forEach(function (row) {
          var detailKey = budgetUsageValue(row, "detailKey");
          if (!detailKey) return;
          var group = groups[detailKey];
          if (!group) {
            group = {
              detailKey: detailKey,
              detailType: budgetUsageValue(row, "detailType"),
              projectId: budgetUsageValue(row, "projectId"),
              projectDisplayId: budgetUsageValue(row, "projectDisplayId"),
              projectName: budgetUsageValue(row, "projectName"),
              detailReference: budgetUsageValue(row, "detailReference"),
              budget: Number(budgetUsageValue(row, "detailBudget") || 0),
              camId: budgetUsageValue(row, "camId"),
              invoices: []
            };
            groups[detailKey] = group;
            orderedGroups.push(group);
          }
          var invoiceId = budgetUsageValue(row, "invoiceId");
          var invoiceAmount = budgetUsageValue(row, "invoiceAmount");
          if (invoiceId != null && invoiceAmount != null) {
            group.invoices.push({
              invoiceId: invoiceId,
              invoiceNumber: budgetUsageValue(row, "invoiceNumber"),
              invoiceStatus: budgetUsageValue(row, "invoiceStatus"),
              invoiceAmount: Number(invoiceAmount),
              vendorName: budgetUsageValue(row, "vendorName")
            });
          }
        });
        return orderedGroups.map(function (group) {
          group.invoiceTotal = group.invoices.reduce(function (total, invoice) {
            return total + invoice.invoiceAmount;
          }, 0);
          group.pendingAmount = group.budget - group.invoiceTotal;
          return group;
        });
      }
      function refreshSelectedBudgetUsageRows() {
        vm.selectedBudgetUsageRows = vm.selectedBudgetUsageSource ? budgetUsageRowsForSource(vm.selectedBudgetUsageSource) : [];
        if (vm.selectedBudgetUsageSource) {
          var projectCET = (vm.budgetUsage || []).filter(function (row) {
            return String(budgetSourceId(row) || "") === String(budgetSourceId(vm.selectedBudgetUsageSource) || "");
          }).reduce(function (total, row) {
            return total + Number(budgetUsageValue(row, "petAmount") || 0);
          }, 0);
          var nonProjectCET = (vm.nonProjectBudgetUsage || []).filter(function (row) {
            return String(budgetSourceId(row) || "") === String(budgetSourceId(vm.selectedBudgetUsageSource) || "");
          }).reduce(function (total, row) {
            return total + Number(budgetUsageValue(row, "amountApprovedAed") || 0);
          }, 0);
          var sourceCET = budgetUsageValue(vm.selectedBudgetUsageSource, "utilization");
          var cetUtilization = sourceCET == null ? projectCET + nonProjectCET : Number(sourceCET);
          var invoiceTotal = vm.selectedBudgetUsageRows.reduce(function (total, group) {
            return total + group.invoiceTotal;
          }, 0);
          vm.selectedBudgetUsageSummary = {
            budget: invoiceTotal,
            utilization: cetUtilization,
            projectCET: projectCET,
            nonProjectCET: nonProjectCET,
            availableBudget: cetUtilization - invoiceTotal
          };
        } else {
          vm.selectedBudgetUsageSummary = null;
        }
      }
      vm.openBudgetSourceUsage = function (budget) {
        vm.selectedBudgetUsageSource = budget;
        refreshSelectedBudgetUsageRows();
        vm.modal = {
          type: "budgetUtilization",
          kicker: "CAPEX/OPEX UTILIZATION",
          title: "Utilization for " + budget.externalId,
        };
        redraw();
      };
      vm.closeBudgetSourceUsage = function () {
        vm.selectedBudgetUsageSource = null;
        vm.selectedBudgetUsageRows = [];
        vm.selectedBudgetUsageSummary = null;
      };
      vm.isBudgetSourceUsageOpen = function (budget) {
        return !!vm.selectedBudgetUsageSource && String(budgetSourceId(vm.selectedBudgetUsageSource) || "") === String(budgetSourceId(budget) || "");
      };
      vm.openReportProjectDetails = function (project) {
        if (!project) return;
        function showReportDetails() {
          var metrics = emptyReportMetrics();
          var rows = (vm.budgetUsage || []).filter(function (row) { return String(row.projectId) === String(project.projectId); });
          addProjectReportMetrics(metrics, project);
          vm.reportDetailProject = project;
          vm.reportDetailBudgetUsage = rows;
          vm.reportDetailSummary = buildReportSummary(project, metrics, rows);
          vm.modal = { type: "reportDetail", kicker: "DASHBOARD REPORT", title: vm.projectDisplayId(project) + " · " + project.projectName };
          redraw();
        }
        if (!vm.demo && !project.petsLoaded) return refreshProjectPets(project.projectId, true, true).then(showReportDetails);
        showReportDetails();
      };
      vm.openPet = function (project, pet) {
        if (!vm.demo && project) {
          return refreshProjectPets(project.projectId, false, true).then(function () {
            var refreshedPet = pet && projectPetById(project, pet.petId || pet.PetId);
            openPetModal(project, refreshedPet || pet);
          });
        }
        openPetModal(project, pet);
      };
      vm.assignmentUsers = function (role) {
        return (vm.userDirectory || []).filter(function (user) { return String(user.roles || "").split(",").indexOf(role) >= 0; });
      };
      function defaultPetAssignments(project) {
        if (!vm.form || vm.isOpexContract(project)) return;
        if (!vm.form.reviewerEmail) {
          var reviewer = vm.assignmentUsers("Reviewer").filter(function (user) { return sameName(user.displayName, project.accountableExecLead); })[0];
          if (reviewer) vm.form.reviewerEmail = reviewer.email;
        }
        if (!vm.form.approverEmail) {
          var approver = vm.assignmentUsers("Approver").filter(function (user) { return sameName(user.displayName, project.accountableExec); })[0];
          if (approver) vm.form.approverEmail = approver.email;
        }
      }
      vm.canChangePetAssignment = function (project, pet) {
        return pet && sameStatus(pet.status, "Pending Review") && (vm.hasRole("Admin") || vm.hasRole("Master") || sameEmail(project && project.requestorEmail, vm.session && vm.session.email));
      };
      vm.openPetAssignment = function (project, pet) {
        vm.selectedProject = project;
        vm.selectedPet = pet;
        vm.form = { reviewerEmail: pet.reviewerEmail || "", approverEmail: pet.approverEmail || "", showAssignmentErrors: false };
        vm.modal = { type: "petAssignment", kicker: "WORKFLOW ASSIGNMENT", title: "Edit reviewer and approver", submit: "Save assignment" };
        loadUserDirectory().then(function () { defaultPetAssignments(project); });
        redraw();
      };
      function openPetModal(project, pet) {
        vm.selectedProject = project;
        vm.selectedPet = pet;
        if (pet && !sameStatus(pet.status || pet.Status, "Draft") && !sameStatus(pet.status || pet.Status, "Pending Review") && !sameStatus(pet.status || pet.Status, "Sent Back")) {
          noticeError("PET requests can be edited only while Draft, Pending Review, or Sent Back.");
          return;
        }
        vm.uploadFile = null;
        vm.petLineUploadFile = null;
        vm.uploadPreview = [];
        vm.form = angular.copy(pet || {
            projectId: project.projectId,
          code: generatedPetReference(),
            currency: "AED",
            requestedAmount: 0,
            reviewRequired: !project.skipReview && !vm.isOpexContract(project),
            approvalRequired: true,
          });
        vm.form.showAssignmentErrors = false;
        vm.form.showBudgetSelectionErrors = false;
        vm.form.showPetLinesError = false;
        vm.form.showCommentsError = false;
        if (pet) {
          vm.form.petId = vm.form.petId || pet.petId || pet.PetId;
          vm.form.projectId = vm.form.projectId || project.projectId;
          vm.form.code = vm.form.code || pet.code || pet.Code;
          vm.form.currency = vm.form.currency || pet.currency || pet.Currency || "AED";
          vm.form.requestedAmount = parseNumericInput(vm.form.requestedAmount || pet.requestedAmount || pet.RequestedAmount);
          vm.form.status = vm.form.status || pet.status || pet.Status;
          if (angular.isUndefined(vm.form.approvalRequired)) {
            var skipApproval = angular.isDefined(vm.form.skipApproval) ? !!vm.form.skipApproval : !!vm.form.SkipApproval;
            vm.form.approvalRequired = !skipApproval;
          }
          if ((vm.form.status === "Draft" || vm.form.status === "Sent Back") && angular.isUndefined(vm.form.reviewRequired)) vm.form.reviewRequired = angular.isDefined(vm.form.ReviewRequired) ? !!vm.form.ReviewRequired : !project.skipReview;
          if (vm.form.status === "Sent Back") vm.form.comments = "";
        }
        vm.form.budgetType = vm.form.budgetType || project.budgetType || (vm.isOpexContract(project) ? "OPEX" : "");
        vm.form.budgetSourceId = vm.form.budgetSourceId || project.budgetSourceId || null;
        if (vm.isOpexContract(project)) vm.form.reviewRequired = false;
        vm.uploadPreview = ((pet && pet.spendItems) || []).map(function (item) { return preparePetUploadRow(angular.extend({ petReference: vm.form.code, projectId: vm.projectDisplayId(project), finalAed: spendItemFinalAed(item) }, item)); });
        vm.recalculateUploadPreview();
        vm.modal = {
          type: "pet",
          kicker: "PET REQUEST",
          title: pet ? "Edit " + vm.form.code : "Create PET for " + vm.projectDisplayId(project),
          submit: vm.isOpexContract(project) ? "Save PET" : pet && vm.form.status === "Sent Back" ? "Resubmit for approval" : pet ? "Save PET" : "Submit for review",
        };
        if (!vm.isOpexContract(project)) loadUserDirectory().then(function () {
          if (!pet || !sameStatus(vm.form.status, "Draft")) defaultPetAssignments(project);
        });
        redraw();
      }
      vm.petVendorOnly = function () { return false; };
      vm.petCommentsMissing = function () { return !String(vm.form && vm.form.comments || "").trim(); };
      vm.openSpend = function (pet) {
        vm.selectedPet = pet;
        vm.selectedProject = vm.projects.filter(function (project) { return project.pets.indexOf(pet) >= 0; })[0];
        vm.selectedPet.spendItems = vm.selectedPet.spendItems || [];
        vm.spendEditable = vm.can("request") && (pet.status === "Draft" || pet.status === "Pending Review" || pet.status === "Sent Back");
        vm.spendFormVisible = false;
        vm.form = { petId: pet.petId, serialNo: "", lineDate: null, lineId: "", department: "", head: petProjectExpenseHead(vm.selectedProject), units: 1, currency: "AED", foreignAmount: 0, exchangeRate: 1, aedAmount: 0, contingencyPercent: 0 };
        vm.modal = { type: "spend", kicker: "PET COST DETAIL", title: "PET line items · " + pet.code, submit: "Save PET line item" };
        redraw();
      };
      vm.addSpend = function () {
        vm.form = { petId: vm.selectedPet.petId, serialNo: "", lineDate: null, lineId: "", department: "", head: petProjectExpenseHead(vm.selectedProject), units: 1, currency: "AED", foreignAmount: 0, exchangeRate: 1, aedAmount: 0, contingencyPercent: 0 };
        assignUniqueLineId(vm.form);
        vm.spendFormVisible = true;
        redraw();
      };
      vm.editSpend = function (item) {
        vm.form = angular.copy(item);
        if (vm.form.lineDate && !angular.isDate(vm.form.lineDate)) vm.form.lineDate = new Date(vm.form.lineDate);
        vm.form.head = petProjectExpenseHead(vm.selectedProject) || vm.form.head;
        vm.form.exchangeRate = parseNumericInput(vm.form.exchangeRate) || (parseNumericInput(vm.form.foreignAmount) ? parseNumericInput(vm.form.aedAmount) / parseNumericInput(vm.form.foreignAmount) : 1);
        vm.spendFormVisible = true;
        redraw();
      };
      vm.openDecision = function (pet, stage) {
        vm.bulkDecisionItems = [];
        vm.decisionPetRows = [];
        vm.decisionSelection = {};
        vm.decisionLinePet = null;
        var project = vm.projects.filter(function (p) {
          return p.pets.indexOf(pet) >= 0;
        })[0];
        if (project && !vm.demo) {
          project.petsLoaded = false;
          loadProjectPets(project, false, true).then(function () {
            openDecisionModal(projectPetById(project, pet.petId) || pet, stage, project);
          });
          return;
        }
        openDecisionModal(pet, stage, project);
      };
      vm.openBulkDecision = function (stage) {
        var items = vm.selectedApprovalItems(stage);
        if (!items.length) { noticeError("Select at least one PET to " + (stage === "approve" ? "approve" : "review") + "."); return; }
        vm.bulkDecisionItems = items;
        vm.decisionLinePet = null;
        vm.selectedProject = items[0].project;
        vm.selectedPet = items[0].pet;
        vm.form = {
          decision: "Approve",
          comments: "",
          budgetSourceId: vm.selectedProject && vm.selectedProject.budgetSourceId,
          requestedAmount: items.reduce(function (total, item) { return total + (Number(item.pet.requestedAmount) || 0); }, 0),
          code: items.length + " PETs selected",
        };
        vm.modal = {
          type: "decision",
          stage: stage,
          bulk: true,
          kicker: stage === "review" ? "REVIEWER DECISION" : "APPROVER DECISION",
          title: stage === "review" ? "Review selected PETs" : "Approve selected PETs",
          submit: "Record decisions",
        };
        redraw();
      };
      function openDecisionModal(pet, stage, project) {
        vm.bulkDecisionItems = [];
        vm.decisionLinePet = null;
        vm.selectedProject = project;
        vm.selectedPet = pet;
        vm.selectedPet.spendItems = vm.selectedPet.spendItems || [];
        vm.form = angular.copy(pet);
        vm.form.decision = "Approve";
        vm.form.comments = "";
        vm.form.budgetSourceId = vm.selectedProject && vm.selectedProject.budgetSourceId;
        vm.modal = {
          type: "decision",
          stage: stage,
          bulk: true,
          kicker:
            stage === "review" ? "REVIEWER DECISION" : "APPROVER DECISION",
          title: stage === "review" ? "Review PET" : "Approve PET",
          submit: "Record decision",
        };
        buildDecisionPetRows(project, pet, stage);
        redraw();
      }
      vm.viewDecisionPetLines = function (item) {
        vm.decisionLinePet = item && item.pet;
        redraw();
      };
      vm.closeDecisionPetLines = function () {
        vm.decisionLinePet = null;
        redraw();
      };
      vm.openProjectActivity = function (project) {
        var isOpexContract = vm.isOpexContract(project);
        vm.selectedProject = project;
        vm.projectActivity = [];
        vm.projectActivityLoading = !vm.demo;
        vm.projectActivityError = "";
        vm.modal = { type: "projectActivity", kicker: isOpexContract ? "OPEX CONTRACT ACTIVITY" : "PROJECT ACTIVITY", title: isOpexContract ? "OPEX Contract Activity" : "Project Activity" };
        redraw();
        if (vm.demo) return;
        $http.get("api/portfolio/projects/" + project.projectId + "/audit").then(function (response) {
          vm.projectActivity = response.data || [];
          vm.projectActivityLoading = false;
          redraw();
        }, function () {
          vm.projectActivityLoading = false;
          vm.projectActivityError = "Unable to load project activity.";
          redraw();
        });
      };
      vm.exportProjectActivity = function () {
        if (!vm.selectedProject || vm.demo || vm.projectActivityLoading) return;
        $http.get("api/portfolio/projects/" + vm.selectedProject.projectId + "/audit/export", { responseType: "blob" }).then(function (response) {
          var blob = new Blob([response.data], { type: response.headers("Content-Type") || "text/csv;charset=utf-8" });
          var url = window.URL.createObjectURL(blob);
          var link = document.createElement("a");
          link.href = url;
          link.download = "project-activity-" + vm.selectedProject.projectId + ".csv";
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(function () { window.URL.revokeObjectURL(url); }, 60000);
        }, function () { noticeError("Unable to export project activity."); });
      };
      vm.openHistory = function (project, pet) {
        vm.selectedProject = project;
        vm.selectedPet = pet;
        vm.history = [];
        vm.modal = { type: "history", kicker: "WORKFLOW HISTORY", title: "History · " + pet.code };
        redraw();
        if (vm.demo) return;
        $http.get("api/portfolio/pets/" + pet.petId + "/history").then(function (response) {
          vm.history = response.data || [];
          redraw();
        }, function () { noticeError("Unable to load workflow history."); });
      };
      vm.openBudgetLine = function (pet, line) {
        vm.selectedPet = pet;
        vm.selectedProject = vm.projects.filter(function (p) { return p.pets.indexOf(pet) >= 0; })[0];
        vm.budgetLineDocumentFiles = {};
        vm.form = angular.copy(
          line || {
            petId: pet.petId,
            currency: "AED",
            camStatus: "Raised to Vendor",
          },
        );
        vm.form.currency = vm.form.currency || vm.form.Currency || "AED";
        vm.form.status = vm.form.status || vm.form.Status;
        vm.form.petId = vm.form.petId || pet.petId;
        vm.selectedPet = projectPetById(vm.selectedProject, vm.form.petId) || pet;
        vm.form.petReference = vm.form.petReference || vm.selectedPet.code;
        vm.form.sourceSpendItemIds = normalizeBudgetLineSourceIds(vm.form.sourceSpendItemIds || vm.form.SourceSpendItemIds || vm.form.spendItemIds || vm.form.SpendItemIds || vm.form.sourceSpendItemId || vm.form.SourceSpendItemId || vm.form.spendItemId || vm.form.SpendItemId);
        if (!line) vm.form.vendor = "";
        applyBudgetLinePetValues();
        if (vm.form.camCreatedDate) vm.form.camCreatedDate = new Date(vm.form.camCreatedDate);
        if (vm.form.camApprovedDate) vm.form.camApprovedDate = new Date(vm.form.camApprovedDate);
        if (vm.form.lpoIssueDate) vm.form.lpoIssueDate = new Date(vm.form.lpoIssueDate);
        if (!line && !vm.form.glNumber) vm.form.glNumber = "";
        vm.modal = {
          type: "budgetLine",
          kicker: "APPROVED PET",
          title: line ? "Edit budget line" : "Add budget line",
          submit: "Save budget line",
        };
        redraw();
      };
      vm.onBudgetLinePetChange = function (skipAutoFill) {
        var pet = projectPetById(vm.selectedProject, vm.form && vm.form.petId);
        if (!pet) { vm.selectedPet = null; vm.budgetLineSpendDetails = []; vm.budgetLineVendorOptions = []; vm.budgetLineSelectedSpendItems = {}; if (vm.form) vm.form.petReference = null; return; }
        var petChanged = !vm.selectedPet || Number(vm.selectedPet.petId) !== Number(pet.petId);
        vm.selectedPet = pet;
        vm.form.petReference = pet.code;
        if (petChanged && !vm.form.budgetLineId) { vm.form.vendor = ""; vm.form.sourceSpendItemIds = []; vm.form.cost = null; }
        if (vm.form.budgetLineId) { refreshBudgetLineSpendDetails(); return; }
        if (skipAutoFill) { refreshBudgetLineSpendDetails(); return; }
        applyBudgetLinePetValues();
      };
      vm.openProjectBudgetLine = function (project) {
        var pet = vm.petForNewBudgetLine(project);
        if (!pet && project && !project.petsLoaded && Number(project.approvedPetCount) > 0) {
          loadProjectPets(project, true).then(function () {
            var loadedPet = vm.petForNewBudgetLine(project);
            if (loadedPet) vm.openBudgetLine(loadedPet);
          });
          return;
        }
        if (!pet) return;
        vm.openBudgetLine(pet);
      };
      vm.openInvoice = function (line, invoice, project) {
        vm.selectedLine = line;
        vm.invoiceDocumentFile = null;
        vm.selectedProject = project || vm.projects.filter(function (p) {
          return p.pets.some(function (pet) { return pet.budgetLines && pet.budgetLines.indexOf(line) >= 0; });
        })[0];
        vm.form = angular.copy(
          invoice || {
            projectId: vm.isOpexContract(vm.selectedProject) ? vm.selectedProject.projectId : null,
            budgetLineId: line ? line.budgetLineId : null,
            vendorName: line ? line.vendor : vm.selectedProject.vendorName,
            glNumber: vm.isOpexContract(vm.selectedProject) ? null : line ? line.glNumber : vm.selectedProject.contractGlNumber,
            invoiceMemoNumber: "",
            invoiceStatus: vm.isOpexContract(vm.selectedProject) ? "In Progress" : "Raised",
          },
        );
        ["paymentDate", "invoiceDate", "vendorSubmissionDate"].forEach(function (key) {
          vm.form[key] = vm.form[key] ? dateInputValue(dateApiValue(vm.form[key])) : null;
        });
        vm.modal = {
          type: "invoice",
          kicker: "INVOICE REGISTER",
          title: invoice ? "Update invoice" : "Add invoice",
          submit: "Save invoice",
          resubmitAllowed: !!invoice && (sameStatus(invoice.invoiceStatus, "Rejected") || sameStatus(invoice.invoiceStatus, "Resubmitted")),
        };
        redraw();
      };
      vm.openContractInvoice = function (project, invoice) { vm.openInvoice(null, invoice, project); };
      vm.openContractInvoiceView = function (project) {
        vm.selectedProject = project;
        vm.selectedLine = null;
        vm.invoices = project.invoices || [];
        vm.modal = { type: "invoiceView", kicker: "OPEX CONTRACT INVOICES", title: "Invoices · " + (project.contractNumber || project.projectName) };
        redraw();
      };
      vm.openBudgetLineDocuments = function (line) {
        vm.selectedLine = line;
        vm.selectedProject = vm.projects.filter(function (p) {
          return p.pets.some(function (pet) { return pet.budgetLines && pet.budgetLines.indexOf(line) >= 0; });
        })[0];
        vm.modal = { type: "budgetLineDocuments", kicker: "BUDGET LINE DOCUMENTS", title: "Documents · " + (line.petReference || line.petCode || line.camId || "Budget Line") };
        redraw();
      };
      vm.openInvoiceView = function (line) {
        vm.selectedLine = line;
        vm.selectedProject = vm.projects.filter(function (p) {
          return p.pets.some(function (pet) { return pet.budgetLines && pet.budgetLines.indexOf(line) >= 0; });
        })[0];
        function showInvoices(sourceLine) {
          vm.selectedLine = sourceLine || line;
          vm.invoices = (vm.selectedLine && vm.selectedLine.invoices) || [];
          vm.modal = { type: "invoiceView", kicker: "INVOICE VIEW", title: "Invoices · " + (vm.selectedLine.petReference || vm.selectedLine.petCode || vm.selectedLine.camId || "Budget Line") };
          redraw();
        }
        if (vm.selectedProject && !vm.demo) {
          refreshProjectPets(vm.selectedProject.projectId, true).then(function () {
            var refreshedLine = null;
            (vm.selectedProject.budgetLines || []).forEach(function (candidate) {
              if (Number(candidate.budgetLineId) === Number(line.budgetLineId)) refreshedLine = candidate;
            });
            showInvoices(refreshedLine);
          });
          return;
        }
        showInvoices(line);
      };
      vm.budgetSourceAmountFields = [
        { key: "budget", label: "Budget (AED)", required: true },
        { key: "actualUtilization", label: "Actual Utilization (AED)" },
        { key: "availableBudget", label: "Available Budget (AED)" },
        { key: "lockedAmount", label: "Locked Amt (AED)" },
        { key: "budgetAfterLocked", label: "Budget after Locked Amt (AED)" },
        { key: "claimAmount", label: "Claim Amt (AED)" },
        { key: "netBalance", label: "Net Balance (AED)" },
      ];
      vm.openBudgetSource = function () {
        vm.form = { budgetType: "", externalId: "", description: "", actualUtilization: 0 };
        vm.modal = {
          type: "budgetSource",
          kicker: "MASTER CONTROL",
          title: "Add CAPEX / OPEX source",
          submit: "Add budget source",
        };
        redraw();
      };
      vm.openBudget = function (budget) {
        vm.selectedBudget = budget;
        vm.form = angular.copy(budget);
        vm.modal = {
          type: "budget",
          kicker: "MASTER CONTROL",
          title: "Edit " + budget.externalId,
          submit: "Update budget",
        };
        redraw();
      };
      vm.openCurrency = function (currency) {
        vm.selectedCurrency = currency || null;
        vm.form = angular.copy(currency || { code: "", name: "", rateToLocal: 1, isActive: true });
        vm.modal = {
          type: "currency",
          kicker: "MASTER CONTROL",
          title: currency ? "Edit " + currency.code : "Add currency",
          submit: currency ? "Update currency" : "Add currency",
        };
        redraw();
      };
      vm.openVendor = function (vendor) {
        vm.selectedVendor = vendor || null;
        vm.form = angular.copy(vendor || { name: "", isActive: true });
        vm.modal = {
          type: "vendor",
          kicker: "MASTER CONTROL",
          title: vendor ? "Edit " + vendor.name : "Add vendor",
          submit: vendor ? "Update vendor" : "Add vendor",
        };
        redraw();
      };
      vm.deleteVendor = function (vendor) {
        if (!vendor || !window.confirm("Delete vendor \"" + vendor.name + "\"? Vendors assigned to OPEX Contracts cannot be deleted. This cannot be undone.")) return;
        var removeVendor = function () {
          vm.vendors = (vm.vendors || []).filter(function (item) { return Number(item.vendorId) !== Number(vendor.vendorId); });
          vm.updateVendorView(true);
          notice("Vendor deleted");
          redraw();
        };
        if (vm.demo) {
          removeVendor();
          return;
        }
        $http.delete("api/portfolio/vendors/" + vendor.vendorId).then(removeVendor, function (response) { noticeError(responseMessage(response, "Unable to delete vendor.")); });
      };
      vm.openVendorContracts = function (vendor) {
        if (!vendor) return;
        vm.vendorContractsVendor = vendor;
        vm.vendorContracts = [];
        vm.vendorContractsError = "";
        vm.vendorContractsLoading = !vm.demo;
        vm.modal = { type: "vendorContracts", kicker: "VENDOR RECORD", title: "Contracts · " + vendor.name };
        redraw();
        if (vm.demo) return;
        $http.get("api/portfolio/vendors/" + vendor.vendorId + "/contracts").then(function (response) {
          vm.vendorContracts = response.data && response.data.contracts || [];
          vm.vendorContractsVendor = response.data && response.data.vendor || vendor;
          vm.vendorContractsLoading = false;
          redraw();
        }, function (response) {
          vm.vendorContractsLoading = false;
          vm.vendorContractsError = responseMessage(response, "Unable to load vendor contracts.");
          redraw();
        });
      };
      vm.openVendorContract = function (contract) {
        if (contract) vm.openProject(contract);
      };
      vm.openPlatform = function (platform) {
        vm.selectedPlatform = platform || null;
        vm.form = angular.copy(platform || { name: "", description: "", isActive: true });
        vm.form.department = normalizeDepartmentOption(vm.form.department);
        vm.modal = {
          type: "platform",
          kicker: "MASTER CONTROL",
          title: platform ? "Edit " + platform.name : "Add platform",
          submit: platform ? "Update platform" : "Add platform",
        };
        redraw();
      };
      vm.togglePlatform = function (platform) {
        if (!platform) return;
        var payload = angular.extend(angular.copy(platform), { isActive: !platform.isActive });
        if (vm.demo) {
          platform.isActive = payload.isActive;
          vm.updatePlatformView(true);
          notice(platform.isActive ? "Platform enabled" : "Platform disabled");
          return;
        }
        $http.post("api/portfolio/platforms", payload).then(function (response) {
          angular.extend(platform, response.data || payload);
          vm.updatePlatformView(true);
          notice(platform.isActive ? "Platform enabled" : "Platform disabled");
          redraw();
        }, function (response) { noticeError(responseMessage(response, "Unable to update platform status.")); });
      };
      vm.platformOptions = function () {
        var selected = vm.form && vm.form.platformId;
        var options = (vm.platforms || []).filter(function (platform) { return platform && (platform.isActive || String(platform.platformId) === String(selected)); });
        if (selected && vm.form.platformName && !options.some(function (platform) { return String(platform.platformId) === String(selected); })) options.push({ platformId: selected, name: vm.form.platformName });
        return options;
      };
      vm.addPlatformInline = function () {
        var input = document.querySelector('input[ng-model="vm.form.newPlatformName"]');
        if (input && !validateRequiredFields(input.parentElement)) return;
        var name = String(vm.form && vm.form.newPlatformName || "").trim();
        if (!validatePlatformDuplicate({ name: name })) return;
        if (vm.demo) {
          var demoPlatform = { platformId: Date.now(), name: name, isActive: true, contractCount: 0 };
          vm.platforms.push(demoPlatform);
          vm.form.platformId = demoPlatform.platformId;
          vm.form.newPlatformName = "";
          vm.form.addingPlatform = false;
          vm.updatePlatformView(true);
          notice("Platform added");
          return;
        }
        $http.post("api/portfolio/platforms", { name: name, isActive: true }).then(function (response) {
          var saved = response.data || {};
          vm.platforms.push(saved);
          vm.updatePlatformView(true);
          vm.form.platformId = saved.platformId;
          vm.form.newPlatformName = "";
          vm.form.addingPlatform = false;
          notice("Platform " + saved.name + " added");
          redraw();
          $timeout(function () { window.jQuery("select[falcon-select2]").trigger("change.select2"); }, 0, false);
        }, function (response) { noticeError(responseMessage(response, "Unable to add platform.")); });
      };
      vm.contractVendorOptions = function () {
        var selected = vm.form && vm.form.vendorId;
        var options = (vm.vendors || []).filter(function (vendor) { return vendor && (vendor.isActive || String(vendor.vendorId) === String(selected)); });
        if (selected && vm.form.vendorName && !options.some(function (vendor) { return String(vendor.vendorId) === String(selected); })) options.push({ vendorId: selected, name: vm.form.vendorName, isActive: true });
        return options;
      };
      vm.addContractVendorInline = function () {
        var input = document.querySelector('input[ng-model="vm.form.newVendorName"]');
        if (input && !validateRequiredFields(input.parentElement)) return;
        var name = String(vm.form && vm.form.newVendorName || "").trim();
        if (!validateVendorDuplicate({ name: name })) return;
        if (vm.demo) {
          var demoVendor = { vendorId: Date.now(), name: name, isActive: true };
          vm.vendors.push(demoVendor);
          vm.form.vendorId = demoVendor.vendorId;
          vm.form.newVendorName = "";
          vm.form.addingVendor = false;
          notice("Vendor added");
          return;
        }
        $http.post("api/portfolio/vendors", { name: name, isActive: true }).then(function (response) {
          var saved = response.data || {};
          vm.vendors.push(saved);
          vm.form.vendorId = saved.vendorId;
          vm.form.newVendorName = "";
          vm.form.addingVendor = false;
          notice("Vendor " + saved.name + " added");
          redraw();
          $timeout(function () { window.jQuery("select[falcon-select2]").trigger("change.select2"); }, 0, false);
        }, function (response) { noticeError(responseMessage(response, "Unable to add vendor.")); });
      };
      vm.openGlFund = function (gl) {
        vm.selectedGlFundItem = gl || null;
        vm.form = angular.copy(gl || { glNumber: "", glName: "", fundAmount: 0, isActive: true });
        vm.modal = {
          type: "gl",
          kicker: "MASTER CONTROL",
          title: gl ? "Edit " + gl.glNumber : "Add GL funding",
          submit: gl ? "Update GL" : "Add GL",
        };
        redraw();
      };
      vm.openGlUtilization = function (gl) {
        if (!gl || !gl.glNumber) return;
        vm.selectedGlUtilization = gl;
        vm.glUtilizationRows = [];
        vm.glUtilizationTotal = 0;
        vm.modal = {
          type: "glUtilization",
          kicker: "GL UTILIZATION",
          title: "Utilization for " + gl.glNumber,
        };
        redraw();
        if (vm.demo) {
          (vm.projects || []).forEach(function (project) {
            ((project && project.pets) || []).forEach(function (pet) {
              ((pet && pet.budgetLines) || []).forEach(function (line) {
                if (normalizedGlNumber(line.glNumber) !== normalizedGlNumber(gl.glNumber)) return;
                vm.glUtilizationRows.push({ demandId: vm.projectDisplayId(project), projectCode: project.projectCode, projectName: project.projectName, projectType: project.projectType, budgetType: project.budgetType, budgetSource: project.budgetSource, petCode: pet.code, petStatus: pet.status, petAmount: pet.requestedAmount, petCurrency: pet.currency, budgetLineId: line.budgetLineId, petReference: line.petReference, vendor: line.vendor, justification: line.justification, budgetLineCost: line.cost, glAmount: line.cost, budgetLineCurrency: line.currency, camId: line.camId, camStatus: line.camStatus, lpoRequest: line.lpoRequest, lpoStatus: line.lpoStatus });
              });
            });
          });
          vm.glUtilizationTotal = vm.glUtilizationRows.reduce(function (total, row) {
            return total + parseNumericInput(row.glAmount);
          }, 0);
          redraw();
          return;
        }
        $http.get("api/portfolio/gl-funds/utilization", { params: { glNumber: gl.glNumber } }).then(function (response) {
          vm.glUtilizationRows = response.data || [];
          vm.glUtilizationTotal = vm.glUtilizationRows.reduce(function (total, row) {
            var amount = row.glAmount != null ? row.glAmount : row.GLAmount;
            return total + parseNumericInput(amount);
          }, 0);
          redraw();
        }, function (response) {
          noticeError(responseMessage(response, "Unable to load GL utilization details."));
        });
      };
      vm.toggleGlFund = function (gl) {
        if (!gl) return;
        var previous = !!gl.isActive;
        vm.selectedGlFundItem = gl;
        vm.form = angular.copy(gl);
        vm.form.isActive = !previous;
        if (vm.demo) {
          angular.extend(gl, vm.form);
          vm.updateGlView(true);
          notice(gl.isActive ? "GL activated" : "GL deactivated");
          redraw();
          return;
        }
        $http.post("api/portfolio/gl-funds", vm.form).then(function (response) {
          angular.extend(gl, response.data || vm.form);
          vm.updateGlView(true);
          notice(gl.isActive ? "GL activated" : "GL deactivated");
          redraw();
        }, function (response) {
          gl.isActive = previous;
          noticeError(responseMessage(response, "Unable to update GL status."));
        });
      };
      vm.openUpload = function (kind, item) {
        var templates = {
          pet: "templates/pet-upload-template.csv",
          budget: "templates/budget-upload-template.csv",
          invoice: "templates/invoice-upload-template.csv",
          contractInvoice: "templates/contract-invoice-upload-template.csv",
          sources: "templates/sources-upload-template.csv",
          nonProject: "templates/non-project-opex-upload-template.csv",
        };
        vm.modal = {
          type: "upload",
          kind: kind,
          kicker: kind === "nonProject" ? "OPEX CONTRACT (LEGACY)" : "BULK IMPORT",
          title:
            kind === "attachment"
              ? "Attach supporting files"
              : kind === "nonProject"
                ? "OPEX Contract line item"
              : kind === "sources"
                ? "Synchronize CAPEX / OPEX"
                : kind === "contractInvoice"
                  ? "Upload OPEX Contract invoices"
                : "Upload " + kind + " records",
          submit: kind === "pet" ? "Save PET rows" : kind === "nonProject" ? "Import OPEX rows" : "Upload files",
          template: templates[kind],
          help:
            kind === "attachment"
              ? "PDF, spreadsheet and image files up to 50 MB."
              : kind === "sources"
                ? "Columns: Type (Capex/Opex), ID, Description, Budget, Actual Utilization, Available Budget, Locked Amt, Budget after Locked Amt, Claim Amt, Net Balance. Existing sources are updated by Type + ID."
                : kind === "nonProject"
                  ? "Add a single legacy OPEX Contract line item manually by selecting an OPEX source from CAPEX / OPEX, or import multiple rows from the template. Supporting documents are optional."
              : kind === "pet"
                ? "Upload the Excel or CSV, review the rows below, edit any fields, or add PET rows manually before saving."
                : kind === "contractInvoice"
                  ? "Invoice Memo Number is optional. Include an Invoice Date in yyyy-MM-dd format for every row. Every imported invoice is linked directly to this OPEX Contract. Status must be In Progress or Paid."
                : "Use the supplied columns in CSV, XLSX, or XLSM format. Invalid rows are rejected with a row-level reason.",
        };
        vm.uploadFile = null;
        vm.uploadFiles = [];
        vm.uploadPreview = [];
        vm.nonProjectSupportingFile = null;
        vm.nonProjectEditId = null;
        vm.nonProjectEntryMode = kind === "nonProject" ? "manual" : "upload";
        vm.form = kind === "nonProject" ? {
          budgetType: "OPEX", amountApprovedAed: null,
          initiative: "", platform: "", lineItem: "", epmId: "", opexReference: "", glNumber: "", budgetApprovedAed: null,
          memoCamId: "", vendor: "", dateRaised: null, lpoSoNumber: "", poDate: null, amsNumber: "", camStatus: "", description: "",
          invoiceMemoNumber: "", invoiceNumber: "", invoiceAmountAed: null, invoiceDate: null, invoiceEntryProcessDate: null,
          invoiceStatus: "", invoiceDescription: "", folder: "", handledBy: "", column1: ""
        } : { item: item };
        if (kind === "pet") {
          vm.form.budgetType = (item && item.budgetType) || (vm.isOpexContract(item) ? "OPEX" : "");
          vm.form.budgetSourceId = (item && item.budgetSourceId) || null;
          ensurePetReferenceNo();
        }
        redraw();
      };
      vm.download = function (kind) {
        window.location.href = "templates/" + kind + "-upload-template.csv";
      };
      function csvColumn(label, key) {
        return { label: label, value: function (row) { return row && row[key]; } };
      }
      function downloadCsv(name, columns, rows) {
        function field(value) {
          if (value === null || typeof value === "undefined") return "\"\"";
          var text = value instanceof Date ? value.toISOString() : String(value);
          if (typeof value === "string" && /^\s*[=+\-@]/.test(text)) text = "'" + text;
          return "\"" + text.replace(/\"/g, "\"\"") + "\"";
        }
        var lines = [columns.map(function (column) { return field(column.label); }).join(",")];
        (rows || []).forEach(function (row) {
          lines.push(columns.map(function (column) { return field(column.value(row)); }).join(","));
        });
        var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
        var url = window.URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = url;
        link.download = "Falcon_" + name + ".csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { window.URL.revokeObjectURL(url); }, 60000);
      }
      vm.exportReport = function (section) {
        if (section === "financial-invoices" && !vm.demo && !vm.vendorInvoicesLoaded) {
          loadVendorInvoices().then(function () {
            if (vm.vendorInvoiceError) noticeError(vm.vendorInvoiceError);
            else vm.exportReport(section);
          });
          return;
        }
        if (section === "financial-invoices" && !vm.demo && vm.vendorInvoiceError) { noticeError(vm.vendorInvoiceError); return; }
        var columns = [];
        var rows = [];
        if (section === "vendor" && vm.vendor360 && vm.vendor360.vendor) {
          var selectedRows = vm.vendor360[vm.vendor360Tab] || [];
          columns = [
            { label: "Project ID", value: function (row) { var project = row.project || (row.entry && row.entry.project); return project && vm.projectDisplayId(project); } },
            { label: "Project", value: function (row) { var project = row.project || (row.entry && row.entry.project); return project && project.projectName; } },
            { label: "Platform", value: function (row) { var project = row.project || (row.entry && row.entry.project); return vm.projectPlatformName(project); } },
            { label: "Platform Department", value: function (row) { var project = row.project || (row.entry && row.entry.project); return vm.projectPlatformDepartment(project); } },
            { label: "Reference", value: function (row) { return (row.invoice && row.invoice.invoiceNumber) || (row.line && (row.line.petReference || row.line.camId)) || (row.entry && row.entry.line && row.entry.line.petReference); } },
            { label: "Status", value: function (row) { return (row.invoice && row.invoice.invoiceStatus) || (row.line && (row.line.lpoStatus || row.line.camStatus)); } },
            { label: "Amount", value: function (row) { return row.amount != null ? row.amount : row.awarded; } },
            { label: "Invoice Date", value: function (row) { return row.invoice && row.invoice.invoiceDate; } },
            { label: "Vendor Submission Date", value: function (row) { return row.invoice && row.invoice.vendorSubmissionDate; } },
            { label: "System Entry Date", value: function (row) { return row.invoice && row.invoice.systemEntryDate; } }
          ];
          downloadCsv("Vendor_" + vm.vendor360.vendor.name.replace(/[^a-z0-9]+/gi, "_"), columns, selectedRows);
          return;
        }
        if (section === "vendor") {
          columns = [csvColumn("Vendor", "name"), csvColumn("Platforms", "platformSummary"), csvColumn("Departments", "departmentSummary"), csvColumn("Awarded", "awarded"), csvColumn("Utilized", "utilized"), csvColumn("Outstanding", "outstanding"), csvColumn("Pending Value", "pendingValue"), csvColumn("Pending Items", "pendingCount")];
          rows = vm.vendorSpendRows;
        } else if (section === "platform-contracts") {
          columns = [csvColumn("Platform", "name"), csvColumn("Department", "department"), csvColumn("Contracts", "contracts"), csvColumn("Invoices", "invoiceCount"), csvColumn("Budget", "totalBudget"), csvColumn("Invoiced", "invoicedAmount"), csvColumn("Outstanding", "outstandingAmount")];
          rows = vm.platformReportRows;
        } else if (section === "contract-register") {
          columns = [
            { label: "Contract Number", value: function (row) { return row.project.contractNumber; } },
            { label: "Project", value: function (row) { return row.project.projectName; } },
            { label: "Vendor", value: function (row) { return row.project.vendorName; } },
            { label: "Platform", value: function (row) { return vm.projectPlatformName(row.project); } },
            { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(row.project); } },
            { label: "Status", value: function (row) { return row.project.contractStatus; } },
            { label: "Start Date", value: function (row) { return row.project.contractStartDate; } },
            { label: "End Date", value: function (row) { return row.project.contractEndDate; } },
            { label: "Budget", value: function (row) { return vm.projectBudgetAmount(row.project); } },
            csvColumn("Invoiced", "invoicedAmount"), csvColumn("Pending Payments", "pendingPaymentAmount"), csvColumn("Invoice Count", "invoiceCount"), csvColumn("Invoice Details", "invoiceSummary")
          ];
          rows = vm.contractReportRows;
        } else if (section === "projects") {
          columns = [
            { label: "Project ID", value: function (row) { return vm.projectDisplayId(row); } },
            csvColumn("Project", "projectName"), csvColumn("Project Type", "projectType"), csvColumn("Budget Type", "budgetType"), csvColumn("Budget Source", "budgetSource"),
            { label: "Budget", value: function (row) { return vm.projectBudgetAmount(row); } },
            csvColumn("Utilized", "utilization"), csvColumn("Vendor", "vendorName"), { label: "Platform", value: function (row) { return vm.projectPlatformName(row); } }, { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(row); } }, csvColumn("Contract Number", "contractNumber"), csvColumn("Contract Year", "contractYear"), csvColumn("Status", "status")
          ];
          rows = vm.projects;
        } else if (section === "approval") {
          columns = [
            { label: "Project ID", value: function (row) { return vm.projectDisplayId(row.project); } },
            { label: "Project", value: function (row) { return row.project.projectName; } },
            { label: "Platform", value: function (row) { return vm.projectPlatformName(row.project); } },
            { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(row.project); } },
            { label: "PET Reference", value: function (row) { return row.line.petReference || row.line.petCode; } },
            { label: "Vendor", value: function (row) { return row.line.vendor; } },
            { label: "Status", value: function (row) { return row.line.camStatus; } },
            { label: "Amount", value: function (row) { return row.line.cost; } },
            { label: "GL Number", value: function (row) { return row.line.glNumber; } }
          ];
          rows = buildApprovalMonitorRows();
        } else if (section === "financial-pets") {
          columns = [csvColumn("PET Status", "status"), csvColumn("Count", "count")];
          rows = [
            { status: "Approved", count: vm.reportMetrics.petsApproved },
            { status: "On track", count: vm.reportMetrics.petsOnTrack },
            { status: "Rejected", count: vm.reportMetrics.petsRejected }
          ];
        } else if (section === "financial-capex" || section === "financial-opex") {
          var isCapexReport = section === "financial-capex";
          var reportBudget = isCapexReport ? vm.reportMetrics.capexBudget : vm.reportMetrics.opexBudget;
          var reportUtilized = isCapexReport ? vm.reportMetrics.capexUtilized : vm.reportMetrics.opexUtilized;
          columns = [csvColumn("Fund", "fund"), csvColumn("Budget", "budget"), csvColumn("Utilized", "utilized"), csvColumn("Remaining", "remaining"), csvColumn("Utilization percent", "utilizationPercent")];
          rows = [{ fund: isCapexReport ? "CAPEX" : "OPEX", budget: reportBudget, utilized: reportUtilized, remaining: reportBudget - reportUtilized, utilizationPercent: vm.percent(reportUtilized, reportBudget) }];
        } else if (section === "financial-invoices") {
          var projectsById = {};
          (vm.projects || []).forEach(function (project) { projectsById[String(project.projectId)] = project; });
          columns = [
            { label: "Project ID", value: function (row) { var project = projectsById[String(row.projectId)]; return project && vm.projectDisplayId(project); } },
            { label: "Project", value: function (row) { var project = projectsById[String(row.projectId)]; return project && project.projectName; } },
            { label: "Project Type", value: function (row) { var project = projectsById[String(row.projectId)]; return project && project.projectType; } },
            { label: "Platform", value: function (row) { return vm.projectPlatformName(projectsById[String(row.projectId)]); } },
            { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(projectsById[String(row.projectId)]); } },
            csvColumn("PET ID", "petId"), csvColumn("Budget Line ID", "budgetLineId"),
            csvColumn("Vendor", "vendorName"), csvColumn("Invoice Number", "invoiceNumber"), csvColumn("Amount", "invoiceAmount"),
            csvColumn("Status", "invoiceStatus"), csvColumn("Invoice Date", "invoiceDate"), csvColumn("Vendor Submission Date", "vendorSubmissionDate"),
            csvColumn("System Entry Date", "systemEntryDate"), csvColumn("Department", "department"), csvColumn("Payment Date", "paymentDate")
          ];
          rows = vendorInvoiceSourceRows();
        } else if (section === "financial-years") {
          columns = [csvColumn("Breakdown", "breakdown"), csvColumn("Year or Group", "name"), csvColumn("Platforms", "platformSummary"), csvColumn("Departments", "departmentSummary"), csvColumn("CAPEX", "capex"), csvColumn("OPEX", "opex"), csvColumn("Total", "total"), csvColumn("Invoice Count", "invoiceCount")];
          rows = vm.dimensionExpenditureRows.map(function (row) { return angular.extend({ breakdown: vm.expenditureDimensionLabel(), name: row.name }, row); });
        } else {
          columns = [csvColumn("Metric", "metric"), csvColumn("Value", "value")];
          rows = [
            { metric: "Registered projects", value: vm.reportMetrics.projectsRegistered },
            { metric: "Approved PETs", value: vm.reportMetrics.petsApproved },
            { metric: "Pending approvals", value: vm.reportMetrics.petsOnTrack },
            { metric: "Invoices raised", value: vm.reportMetrics.invoicesRaised },
            { metric: "Outstanding invoices", value: vm.reportMetrics.invoicesOutstanding },
            { metric: "CAPEX budget", value: vm.reportMetrics.capexBudget },
            { metric: "CAPEX utilized", value: vm.reportMetrics.capexUtilized },
            { metric: "OPEX budget", value: vm.reportMetrics.opexBudget },
            { metric: "OPEX utilized", value: vm.reportMetrics.opexUtilized }
          ];
        }
        downloadCsv("Report_" + String(section || "Dashboard").replace(/[^a-z0-9]+/gi, "_"), columns, rows);
      };
      vm.exportActiveRecords = function () {
        if (vm.tab === "reports") { vm.exportReport(vm.reportSection); return; }
        var columns = [];
        var rows = [];
        if (vm.tab === "portfolio") {
          columns = [{ label: "Project ID", value: function (row) { return vm.projectDisplayId(row); } }, csvColumn("Project", "projectName"), csvColumn("Type", "projectType"), csvColumn("Budget Type", "budgetType"), csvColumn("Budget", "budget"), csvColumn("Vendor", "vendorName"), { label: "Platform", value: function (row) { return vm.projectPlatformName(row); } }, { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(row); } }, csvColumn("Status", "status")];
          rows = vm.projects.filter(function (row) { return !vm.isOpexContract(row); });
        } else if (vm.tab === "opexContracts") {
          columns = [{ label: "Contract Number", value: function (row) { return row.contractNumber; } }, csvColumn("Initiative / Title", "projectName"), csvColumn("Project Type", "projectType"), csvColumn("Contract Budget", "contractBudget"), csvColumn("Vendor", "vendorName"), { label: "Platform", value: function (row) { return vm.projectPlatformName(row); } }, csvColumn("Contract Year", "contractYear"), csvColumn("Status", "contractStatus"), csvColumn("Invoices", "invoiceCount")];
          rows = vm.projects.filter(vm.isOpexContract);
        } else if (vm.tab === "approvals") {
          columns = [{ label: "Project ID", value: function (row) { return vm.projectDisplayId(row.project); } }, { label: "Project", value: function (row) { return row.project.projectName; } }, { label: "Platform", value: function (row) { return vm.projectPlatformName(row.project); } }, { label: "Platform Department", value: function (row) { return vm.projectPlatformDepartment(row.project); } }, { label: "PET", value: function (row) { return row.pet.code; } }, { label: "Status", value: function (row) { return row.pet.status; } }, { label: "Amount", value: function (row) { return row.requestedAmount; } }];
          rows = vm.approvalItems;
        } else if (vm.tab === "budgets") { columns = [csvColumn("Type", "budgetType"), csvColumn("Source", "externalId"), csvColumn("Description", "description"), csvColumn("Budget", "budget"), csvColumn("CET Utilization", "utilization"), csvColumn("Actual Utilization", "actualUtilization"), csvColumn("Available", "availableBudget")]; rows = vm.budgets; }
        else if (vm.tab === "currencies") { columns = [csvColumn("Code", "code"), csvColumn("Name", "name"), csvColumn("Rate to Local", "rateToLocal"), csvColumn("Active", "isActive")]; rows = vm.currencies; }
        else if (vm.tab === "vendors") { columns = [csvColumn("Vendor", "name"), csvColumn("Active", "isActive"), csvColumn("Created", "createdUtc"), csvColumn("Updated", "updatedUtc")]; rows = vm.vendors; }
        else if (vm.tab === "platforms") { columns = [csvColumn("Platform", "name"), { label: "Department", value: function (row) { return vm.departmentDisplayName(row.department); } }, csvColumn("Description", "description"), csvColumn("Contracts", "contractCount"), csvColumn("Active", "isActive")]; rows = vm.platforms; }
        else if (vm.tab === "gl") { columns = [csvColumn("GL Number", "glNumber"), csvColumn("Name", "glName"), csvColumn("Fund Amount", "fundAmount"), csvColumn("CET Utilization", "reservedAmount"), csvColumn("Available", "availableBalance"), csvColumn("Active", "isActive")]; rows = vm.glFunds; }
        else if (vm.tab === "roles") { columns = [csvColumn("Name", "displayName"), csvColumn("Email", "email"), csvColumn("Roles", "roleList"), csvColumn("Active", "isActive"), csvColumn("Portal Access", "portalAccess")]; rows = vm.roleUsers; }
        downloadCsv("Records_" + String(vm.tab).replace(/[^a-z0-9]+/gi, "_"), columns, rows);
      };
      vm.canChangeNonProjectOpex = function (row) {
        return vm.can("request") && (vm.hasRole("Master") || createdByCurrentUser(row));
      };
      vm.editNonProjectOpex = function (row) {
        vm.openUpload("nonProject");
        vm.modal.title = "Edit OPEX Contract line item";
        vm.nonProjectEditId = row.nonProjectOpexLineId;
        Object.keys(vm.form).forEach(function (key) {
          if (row[key] !== undefined) vm.form[key] = row[key];
        });
        ["dateRaised", "poDate", "invoiceDate", "invoiceEntryProcessDate"].forEach(function (key) {
          vm.form[key] = vm.form[key] ? new Date(vm.form[key]) : null;
        });
        redraw();
      };
      vm.deleteNonProjectOpex = function (row) {
        if (!window.confirm("Delete OPEX Contract line item \"" + (row.lineItem || row.nonProjectOpexLineId) + "\"? This cannot be undone.")) return;
        $http.post("api/portfolio/non-project-opex/" + row.nonProjectOpexLineId + "/delete").then(function () {
          notice("OPEX Contract line item deleted.");
          loadDashboard();
        }, function (response) { noticeError(responseMessage(response, "Unable to delete the OPEX Contract line item.")); });
      };
      vm.close = function () {
        vm.modal = null;
        vm.form = {};
        vm.uploadFile = null;
        vm.nonProjectSupportingFile = null;
        vm.nonProjectEditId = null;
        vm.petRowEditor = null;
        vm.uploadPreview = [];
        vm.bulkDecisionItems = [];
        vm.decisionPetRows = [];
        vm.decisionSelection = {};
        vm.budgetLineSpendDetails = [];
        vm.budgetLineSelectedSpendItems = {};
        vm.glUtilizationRows = [];
        vm.selectedGlUtilization = null;
        vm.selectedBudgetUsageSource = null;
        vm.selectedBudgetUsageRows = [];
        vm.budgetLineDocumentFiles = {};
        vm.invoiceDocumentFile = null;
        if (pendingRefresh) scheduleAutoRefresh();
        redraw();
      };
      function runBulkImport(kind, parentId, onDone) {
        if (!vm.uploadFile) { noticeError("Choose a CSV or Excel file first."); return; }
        var formData = new FormData();
        formData.append("file", vm.uploadFile);
        $http.post("api/portfolio/bulk/" + kind + "/" + parentId, formData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } }).then(function (response) {
          notice((response.data.imported || 0) + " row(s) imported.");
          vm.uploadFile = null;
          vm.close();
          loadDashboard().then(function () { if (onDone) onDone(); });
        }, function (response) {
          noticeError(responseMessage(response, "Import failed."));
        });
      }
      function saveNonProjectOpexUpload() {
        if (vm.nonProjectEntryMode === "manual") {
          var payload = angular.extend({}, vm.form, { budgetType: "OPEX" });
          var badNumber = ["budgetApprovedAed", "amountApprovedAed", "invoiceAmountAed"].some(function (key) {
            var text = String(payload[key] == null ? "" : payload[key]).replace(/,/g, "").trim();
            payload[key] = text === "" ? null : Number(text);
            return text !== "" && !isFinite(payload[key]);
          });
          if (badNumber) { noticeError("Amounts must be valid numbers."); return; }
          if (!String(payload.initiative || "").trim() || !String(payload.lineItem || "").trim() || !String(payload.vendor || "").trim() || !(payload.amountApprovedAed > 0)) {
            noticeError("Initiative, Line Item, Vendor, and a positive Amount Apprd(AED) are required."); return;
          }
          if (!payload.opexReference) { noticeError("Select the OPEX source from CAPEX / OPEX."); return; }
          var isEdit = !!vm.nonProjectEditId;
          var url = isEdit ? "api/portfolio/non-project-opex/" + vm.nonProjectEditId : "api/portfolio/non-project-opex";
          $http.post(url, payload).then(function (response) {
            var batchId = response.data && response.data.batchId;
            var savedMessage = isEdit ? "OPEX Contract line item updated." : "OPEX Contract line item saved.";
            if (!vm.nonProjectSupportingFile) {
              notice(savedMessage);
              vm.close();
              loadDashboard();
              return;
            }
            uploadAttachment("NonProjectOpexBatch", batchId, vm.nonProjectSupportingFile).then(function () {
              notice(savedMessage + " Supporting document saved.");
              vm.close();
              loadDashboard();
            }, function (uploadResponse) {
              noticeError("Record saved, but supporting document upload failed. " + responseMessage(uploadResponse, "Retry the document upload."));
              loadDashboard();
            });
          }, function (response) { noticeError(responseMessage(response, "Unable to save the OPEX Contract line item.")); });
          return;
        }
        if (!vm.uploadFile) { noticeError("Choose the OPEX Contract CSV or Excel file first."); return; }
        var formData = new FormData();
        formData.append("dataFile", vm.uploadFile);
        if (vm.nonProjectSupportingFile) formData.append("supportingFile", vm.nonProjectSupportingFile);
        $http.post("api/portfolio/non-project-opex/import", formData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } }).then(function (response) {
          notice(((response.data && response.data.imported) || 0) + " OPEX Contract line item(s) imported.");
          vm.close();
          loadDashboard();
        }, function (response) {
          noticeError(responseMessage(response, "Unable to import OPEX Contract line items."));
        });
      }
      function uploadAttachment(entityType, entityId, file) {
        if (!file || !entityId || vm.demo) return $q.when();
        if (!validateUploadFileSize(file)) return $q.reject({ data: { message: uploadFileSizeMessage(file) } });
        var formData = new FormData();
        formData.append("file", file);
        return $http.post("api/portfolio/attachments/" + entityType + "/" + entityId, formData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } });
      }
      function validateUploadFiles(files) {
        for (var index = 0; index < files.length; index++) if (!validateUploadFileSize(files[index])) return false;
        return true;
      }
      function validateUploadFileSize(file) {
        if (!file || !file.size || file.size <= maxUploadBytes) return true;
        noticeError(uploadFileSizeMessage(file));
        return false;
      }
      function uploadFileSizeMessage(file) {
        return (file && file.name || "Selected file") + " is larger than 50 MB. Please upload a smaller file.";
      }
      function uploadAttachments(entityType, entityId, files) {
        var uploads = [];
        (files || []).forEach(function (file) {
          if (file) uploads.push(uploadAttachment(entityType, entityId, file));
        });
        return uploads.length ? $q.all(uploads) : $q.when();
      }
      function uploadBudgetLineDocuments(budgetLineId) {
        if (vm.demo) return $q.when();
        var documents = [];
        vm.budgetLineDocumentTypes.forEach(function (type) {
          var file = vm.budgetLineDocumentFiles && vm.budgetLineDocumentFiles[type.key];
          if (file) documents.push({ type: type, file: file });
        });
        if (!documents.length) return $q.when();
        if (!budgetLineId) return $q.reject({ data: { message: "Budget Line was saved but the saved Budget Line ID was not returned for document upload." } });
        var chain = $q.when();
        documents.forEach(function (document) {
          chain = chain.then(function () {
            return uploadAttachment(document.type.entityType, budgetLineId, document.file).then(null, function (response) {
              return $q.reject({ data: { message: document.type.label + " document upload failed. " + responseMessage(response, "The server returned a generic upload error. Apply Database/034_Attachment_Upload_Reliability.sql and rebuild/restart the web app.") } });
            });
          });
        });
        return chain;
      }
      function uploadInvoiceDocument(invoiceId) {
        if (!invoiceId || !vm.invoiceDocumentFile || vm.demo) return $q.when();
        return uploadAttachment("InvoiceDocument", invoiceId, vm.invoiceDocumentFile);
      }
      vm.downloadAttachment = function (attachment, viewInline) {
        if (!attachment || !attachment.attachmentId) return;
        var viewer = viewInline ? window.open("", "_blank") : null;
        var urlPath = "api/portfolio/attachments/" + attachment.attachmentId + (viewInline ? "?inline=true" : "");
        $http.get(urlPath, { responseType: "blob" }).then(function (response) {
          var type = response.headers("Content-Type") || attachment.contentType || "application/octet-stream";
          var blob = new Blob([response.data], { type: type });
          var url = window.URL.createObjectURL(blob);
          if (viewInline) {
            if (viewer) viewer.location.href = url;
            else window.open(url, "_blank");
          }
          else {
            var link = document.createElement("a");
            link.href = url;
            link.download = attachment.originalName || "attachment";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
          }
          setTimeout(function () { window.URL.revokeObjectURL(url); }, 60000);
        }, function (response) {
          if (viewer) viewer.close();
          noticeError(responseMessage(response, "Unable to download the document."));
        });
      };
      function savePreviewItems(petId) {
        if ((vm.uploadPreview || []).length && !petId) return $q.reject({ data: { message: "PET was saved, but the PET id was not returned." } });
        var chain = $q.when();
        (vm.uploadPreview || []).forEach(function (row) {
          chain = chain.then(function () {
            var payload = angular.extend({}, row, { petId: petId });
            applyPetProjectDefaults(payload);
            calculatePetUploadRow(payload, true);
            payload.units = parseNumericInput(payload.units);
            payload.unitPrice = parseNumericInput(payload.unitPrice);
            payload.foreignAmount = parseNumericInput(payload.foreignAmount);
            payload.exchangeRate = currencyRateToLocal(payload.currency, payload.exchangeRate);
            payload.aedAmount = parseNumericInput(payload.aedAmount);
            payload.contingencyPercent = parseNumericInput(payload.contingencyPercent);
            payload.yearlyRecurrence = blankNumericInput(payload.yearlyRecurrence) ? null : parseNumericInput(payload.yearlyRecurrence);
            return $http.post("api/portfolio/spend-items", payload);
          });
        });
        return chain;
      }
      function responseMessage(response, fallback) {
        if (!response || response.data == null) return fallback;
        if (response.status === 401) { vm.signOut(); return "Your session has expired or is not authenticated. Please sign in again before saving."; }
        if (response.status === 403) return "Your account does not have permission to save this item. Ask an admin to assign the required role.";
        if (typeof response.data === "string") return /<html|<!doctype/i.test(response.data) ? fallback : response.data;
        var message = response.data.message || response.data.Message;
        var detail = response.data.exceptionMessage || response.data.ExceptionMessage;
        if (message && !/^An error has occurred\.?$/i.test(message)) return message;
        return detail || fallback || message;
      }
      function authResponseMessage(response, fallback) {
        if (response && response.status === 401) return vm.auth && vm.auth.mode === "login" ? "Invalid email ID or password." : "Invalid email ID, security question, or security answer.";
        if (!response || response.data == null) return fallback;
        if (typeof response.data === "string") return /<html|<!doctype/i.test(response.data) ? fallback : response.data;
        return response.data.message || response.data.Message || fallback;
      }
      vm.saveModal = function (saveAsDraft) {
        var type = vm.modal.type;
        saveAsDraft = !!saveAsDraft;
        if (!saveAsDraft && type === "budgetLine" && vm.budgetLineSpendDetails.length && !selectedBudgetLineSpendItems().length) {
          vm.form.showBudgetLineSelectionError = true;
          return;
        }
        if (!saveAsDraft && !validateRequiredFields(document.querySelector(".modal form"))) return;
        if (type === "opexBudget") { saveOpexContractBudget(); return; }
        if (type === "profile") { saveDelegation(); return; }
        if (type === "user") { vm.saveManagedUser(); return; }
        if (type === "upload" && vm.modal.kind === "nonProject") { saveNonProjectOpexUpload(); return; }
        if (type === "petAssignment") {
          vm.form.showAssignmentErrors = true;
          if (!vm.form.reviewerEmail || !vm.form.approverEmail) return;
          vm.form.showAssignmentErrors = false;
          if (vm.demo) { vm.selectedPet.reviewerEmail = vm.form.reviewerEmail; vm.selectedPet.approverEmail = vm.form.approverEmail; vm.close(); return; }
          $http.post("api/portfolio/pets/" + vm.selectedPet.petId + "/assignment", vm.form).then(function () {
            notice("Workflow assignment updated");
            var projectId = vm.selectedProject.projectId;
            vm.close();
            refreshProjectPets(projectId, true);
          }, function (response) { noticeError(responseMessage(response, "Unable to update the workflow assignment.")); });
          return;
        }
        if (type === "project" && vm.form.isOpexContract) {
          vm.form.showOpexRequiredErrors = true;
          vm.form.showOpexRegistrationErrors = !saveAsDraft && (!vm.form.isEdit || vm.form.isDraft);
          vm.form.showOpexDraftRequiredErrors = saveAsDraft;
          if (!String(vm.form.projectName || "").trim()) { noticeError("Initiative / Title is required."); return; }
        }
        if (type === "project" && !validateProjectRegistration(true)) return;
        if (type === "project") {
          vm.form.showProjectSizingError = !saveAsDraft && (!vm.form.isEdit || vm.form.isDraft) && !vm.form.isOpexContract && !vm.projectSizingComplete();
          if (vm.form.showProjectSizingError) return;
        }
        if (type === "project" && !saveAsDraft && (!vm.form.isEdit || vm.form.isDraft) && vm.form.isOpexContract && !vm.form.platformId) { noticeError("Platform is required."); return; }
        if (type === "project" && !saveAsDraft && (!vm.form.isEdit || vm.form.isDraft) && vm.form.isOpexContract && (!vm.form.vendorId || !String(vm.form.contractNumber || "").trim() || !vm.form.contractStartDate || !vm.form.contractEndDate || vm.form.contractBudget == null || String(vm.form.contractBudget).trim() === "" || !vm.form.budgetSourceId)) { noticeError("OPEX budget source, vendor, contract number, dates and budget are required."); return; }
        if (type === "project" && !vm.demo) {
          // Registration is one-time (no projectId -> insert); every save after that is an
          // update against the same projectId, so a project can be edited any number of times.
          updateProjectSizeFromScores();
          var payload = {
            projectId: vm.form.projectId || null,
            isJira: !!vm.form.isJira,
            saveAsDraft: saveAsDraft,
            jiraKey: vm.form.isJira ? vm.form.jiraKey : null,
            projectName: vm.form.projectName,
            projectType: vm.form.projectType,
            accountableExecLead: vm.form.accountableExecLead,
            accountableExec: vm.form.accountableExec,
            smeLead: vm.form.smeLead,
            projectSize: vm.form.isOpexContract ? null : vm.form.projectSize,
            projectSizingScores: vm.form.isOpexContract ? null : projectSizingPayload(),
            projectManager: vm.form.isOpexContract ? null : vm.form.projectManager,
            budgetType: vm.form.budgetType || null,
            budgetSourceId: vm.form.budgetType ? vm.form.budgetSourceId : null,
            isOpexContract: !!vm.form.isOpexContract,
            platformId: vm.form.isOpexContract ? (vm.form.platformId || null) : null,
            vendorId: vm.form.isOpexContract ? (vm.form.vendorId || null) : null,
            contractNumber: vm.form.isOpexContract ? vm.form.contractNumber : null,
            contractStartDate: vm.form.isOpexContract ? dateApiValue(vm.form.contractStartDate) : null,
            contractEndDate: vm.form.isOpexContract ? dateApiValue(vm.form.contractEndDate) : null,
            contractBudget: vm.form.isOpexContract ? parseNumericInput(vm.form.contractBudget) : null,
            contractGlNumber: vm.form.isOpexContract ? vm.form.contractGlNumber : null,
            memoCamId: vm.form.isOpexContract ? vm.form.memoCamId : null,
            memoCamStatus: vm.form.isOpexContract ? vm.form.memoCamStatus : null,
            lpoSoNumber: vm.form.isOpexContract ? vm.form.lpoSoNumber : null,
            contractDescription: vm.form.isOpexContract ? vm.form.contractDescription : null,
            contractStatus: vm.form.isOpexContract ? (vm.form.contractStatus || "Open") : null,
          };
          $http.post("api/portfolio/projects", payload).then(function (response) {
            notice(saveAsDraft ? "Draft saved" : payload.isOpexContract ? (payload.projectId ? "OPEX Contract updated" : "OPEX Contract registered") : payload.projectId ? "Project updated" : "Project registered");
            var responseProject = response && response.data || {};
            var savedProject = normalizeProjectSizing(angular.extend({}, vm.form, responseProject, payload));
            if (savedProject) savedProject.projectId = savedProject.projectId || responseProject.projectId || responseProject.ProjectId || vm.form.projectId;
            if (payload.projectId) {
              var existing = vm.projects.filter(function (project) { return Number(project.projectId) === Number(payload.projectId); })[0];
              if (existing) angular.extend(existing, savedProject);
            } else if (savedProject) {
              vm.projects.unshift(savedProject);
            }
            vm.close();
            loadDashboard();
          }, function (response) {
            noticeError(responseMessage(response, "Unable to save the project."));
          });
          return;
        }
        if (type === "project") {
          var existing =
            vm.form.projectId &&
            vm.projects.filter(function (p) {
              return p.projectId === vm.form.projectId;
            })[0];
          var budget = vm.budgets.filter(function (b) {
            return String(b.budgetSourceId) === String(vm.form.budgetSourceId);
          })[0];
          if (existing) angular.extend(existing, vm.form);
          else {
            vm.form.projectId = vm.projects.length + 1;
            vm.form.projectCode =
              "PRJ-" + ("000000" + vm.form.projectId).slice(-6);
            vm.form.jiraKey = vm.form.isJira ? vm.form.jiraKey : null;
            vm.form.requestorEmail = vm.session.email;
            vm.form.requestorName = vm.session.displayName;
            vm.form.status = saveAsDraft ? "Draft" : vm.form.isDraft ? (vm.form.isOpexContract ? "Registered" : "Active") : "Active";
            vm.form.createdUtc = new Date();
            vm.form.pets = [];
            vm.form.petsLoaded = true;
            vm.form.budgetSource = budget ? budget.externalId : "Not required";
            vm.form.availableBudget = budget ? budget.availableBudget : 0;
            vm.projects.unshift(vm.form);
            if (!saveAsDraft) vm.metrics.projectsRegistered++;
          }
          if (existing && saveAsDraft) vm.form.status = "Draft";
          else if (existing && vm.form.isDraft) vm.form.status = vm.form.isOpexContract ? "Registered" : "Active";
          if (existing) existing.status = vm.form.status;
          vm.form.isDraft = saveAsDraft;
          prepareProjects();
          vm.updateView();
          notice(saveAsDraft ? "Draft saved" : "Project saved");
        }
        if (type === "pet" && !vm.demo) {
          if (vm.petVendorOnly()) {
            if (!validatePetLineVendors()) return;
            var vendorPayload = {
              petId: vm.form.petId,
              projectId: vm.form.projectId || vm.selectedProject.projectId,
              code: vm.form.code,
                requestedAmount: parseNumericInput(vm.form.requestedAmount),
              currency: vm.form.currency || "AED",
              vendorName: vm.form.vendorName,
              vendorNameOnly: true,
              budgetType: vm.form.budgetType || vm.selectedProject.budgetType,
              budgetSourceId: vm.form.budgetSourceId || vm.selectedProject.budgetSourceId,
              spendItems: petLineVendorPayloads(vm.form.petId),
            };
            $http.post("api/portfolio/pets", vendorPayload).then(function () {
              (vm.uploadPreview || []).forEach(function (row) {
                var item = (vm.selectedPet.spendItems || []).filter(function (candidate) { return Number(candidate.spendItemId) === Number(row.spendItemId); })[0];
                if (item) item.vendor = row.vendor;
              });
              notice("PET vendor name updated");
              vm.close();
            }, function (response) {
              noticeError(responseMessage(response, "Unable to update the PET vendor name."));
            });
            return;
          }
          if (!saveAsDraft && vm.form.status === "Sent Back" && vm.petCommentsMissing()) { vm.form.showCommentsError = true; return; }
          vm.form.showCommentsError = false;
          if (!saveAsDraft && !vm.selectedPet && !(vm.uploadPreview || []).length) { vm.form.showPetLinesError = true; return; }
          vm.form.showPetLinesError = false;
          if ((vm.uploadPreview || []).length && !validatePetUploadRows()) return;
          vm.form.requestedAmount = vm.petUploadTotal;
          vm.form.showAssignmentErrors = !saveAsDraft && ((vm.form.reviewRequired && !vm.form.reviewerEmail) || (vm.form.approvalRequired && !vm.form.approverEmail));
          if (vm.form.showAssignmentErrors) return;
          if (!saveAsDraft && !validatePetRequestAmount(vm.selectedProject, vm.selectedPet, vm.form.requestedAmount)) return;
          var supportingDocument = vm.uploadFile;
          var petPayload = {
            petId: vm.form.petId || null,
            projectId: vm.selectedProject.projectId,
            saveAsDraft: saveAsDraft,
            code: vm.form.code,
            requestedAmount: (vm.uploadPreview || []).length ? vm.petUploadTotal : parseNumericInput(vm.form.requestedAmount),
            currency: vm.form.currency,
            vendorName: vm.form.vendorName,
            comments: vm.form.comments,
            reviewRequired: vm.form.reviewRequired,
            skipApproval: !vm.form.approvalRequired,
            reviewerEmail: (saveAsDraft || vm.form.reviewRequired) ? vm.form.reviewerEmail : null,
            approverEmail: (saveAsDraft || vm.form.approvalRequired) ? vm.form.approverEmail : null,
            budgetType: vm.form.budgetType || vm.selectedProject.budgetType,
            budgetSourceId: vm.form.budgetSourceId || vm.selectedProject.budgetSourceId,
            spendItems: petLinePayloads(vm.form.petId || 0),
          };
          if (!saveAsDraft && !validatePetBudgetSelection()) return;
          $http.post("api/portfolio/pets", petPayload).then(function (response) {
            applyProjectBudgetSelection(vm.selectedProject);
            var savedPetId = petPayload.petId || response.data && (response.data.petId || response.data.PetId);
            uploadAttachment("PET", savedPetId, supportingDocument).then(function () {
              notice(saveAsDraft ? "PET draft saved" : vm.isOpexContract(vm.selectedProject) ? "PET saved and approved (OPEX Contract - no review or approval required)" :
                petPayload.skipApproval && !petPayload.reviewRequired ? "PET approved on save (reviewer and approver skipped)" :
                petPayload.skipApproval ? "PET submitted for review; reviewer approval will finalize it" :
                vm.form.status === "Sent Back" ? "PET resubmitted for approval" : petPayload.petId ? "PET updated" :
                petPayload.reviewRequired ? "PET submitted for review" : "PET sent directly to the approver");
              vm.close();
              refreshProjectPets(petPayload.projectId, true);
              loadVendors(false);
              loadDashboard();
            }, function (attachmentResponse) {
              noticeError(responseMessage(attachmentResponse, "PET was saved, but the supporting document upload failed."));
            });
          }, function (response) {
            noticeError(responseMessage(response, "Unable to save the PET."));
          });
          return;
        }
        if (type === "pet") {
          if (vm.petVendorOnly()) {
            if (!validatePetLineVendors()) return;
            (vm.uploadPreview || []).forEach(function (row) {
              var item = (vm.selectedPet.spendItems || []).filter(function (candidate) { return Number(candidate.spendItemId) === Number(row.spendItemId); })[0];
              if (item) item.vendor = row.vendor;
            });
            notice("PET vendor name updated");
            vm.close();
            return;
          }
          if (!saveAsDraft && vm.form.status === "Sent Back" && !String(vm.form.comments || "").trim()) { noticeError("Requester comments / amendment notes are required before resubmitting."); return; }
          if ((vm.uploadPreview || []).length && !validatePetUploadRows()) return;
          if ((vm.uploadPreview || []).length) vm.form.requestedAmount = vm.petUploadTotal;
          else vm.form.requestedAmount = parseNumericInput(vm.form.requestedAmount);
          if (!saveAsDraft && !validatePetRequestAmount(vm.selectedProject, vm.selectedPet, vm.form.requestedAmount)) return;
          var wasSentBack = vm.selectedPet && vm.selectedPet.status === "Sent Back";
          if (saveAsDraft && wasSentBack) { noticeError("A sent-back PET must be resubmitted through the approval workflow."); return; }
          var demoPetId = vm.form.petId || Date.now();
          vm.form.spendItems = (vm.uploadPreview || []).length ? petLinePayloads(demoPetId) : (vm.form.spendItems || []);
          if (vm.selectedPet) angular.extend(vm.selectedPet, vm.form);
          else {
            vm.form.petId = demoPetId;
            vm.form.status = saveAsDraft ? "Draft" : vm.form.reviewRequired ? "Pending Review" : !vm.form.approvalRequired ? "Approved" : "Pending Approval";
            vm.form.createdUtc = new Date();
            vm.form.spendItems = vm.form.spendItems || [];
            vm.form.budgetLines = [];
            vm.selectedProject.pets.push(vm.form);
            vm.metrics.petsOnTrack++;
          }
          if (wasSentBack) vm.selectedPet.status = vm.form.reviewRequired ? "Pending Review" : !vm.form.approvalRequired ? "Approved" : "Pending Approval";
          if (!saveAsDraft) vm.selectedProject.status = wasSentBack ? vm.selectedPet.status : vm.form.reviewRequired ? "Pending Review" : !vm.form.approvalRequired ? "Approved" : "Pending Approval";
          prepareProjects();
          vm.updateView();
          notice(saveAsDraft ? "PET draft saved" : !vm.form.approvalRequired && !vm.form.reviewRequired ? "PET approved on save (reviewer and approver skipped)" :
            !vm.form.approvalRequired ? "PET submitted for review; reviewer approval will finalize it" :
            wasSentBack ? "PET resubmitted for approval" : vm.selectedPet ? "PET updated" :
            vm.form.reviewRequired ? "PET submitted to the Accountable Executive Lead" : "PET sent directly to the Accountable Executive");
        }
        if (type === "spend" && !vm.demo) {
          if (!validateSpendFormAmounts(vm.form)) return;
          vm.recalculateSpendForm();
          var spendPayload = angular.extend({}, vm.form, { petId: vm.selectedPet.petId });
          spendPayload.head = petProjectExpenseHead(vm.selectedProject) || spendPayload.head;
          assignUniqueLineId(spendPayload, vm.form);
          spendPayload.units = parseNumericInput(spendPayload.units);
          spendPayload.unitPrice = parseNumericInput(spendPayload.unitPrice);
          spendPayload.foreignAmount = spendForeignAmount(spendPayload);
          spendPayload.exchangeRate = currencyRateToLocal(spendPayload.currency, spendPayload.exchangeRate);
          spendPayload.aedAmount = spendAedAmount(spendPayload);
          spendPayload.contingencyPercent = parseNumericInput(spendPayload.contingencyPercent);
          if (!validatePetRequestAmount(vm.selectedProject, vm.selectedPet, petFinalAedWithSpend(vm.selectedPet, spendPayload))) return;
          var isNewSpend = !spendPayload.spendItemId;
          $http.post("api/portfolio/spend-items", spendPayload).then(function (response) {
            var saved = response.data || {};
            spendPayload.spendItemId = saved.spendItemId || spendPayload.spendItemId;
            spendPayload.foreignAmount = spendPayload.foreignAmount || spendPayload.units * spendPayload.unitPrice;
            spendPayload.aedAmount = spendPayload.aedAmount || spendPayload.foreignAmount;
            if (isNewSpend) vm.selectedPet.spendItems.push(spendPayload);
            else angular.extend(vm.selectedPet.spendItems.filter(function (item) { return item.spendItemId === spendPayload.spendItemId; })[0] || {}, spendPayload);
            if (saved.finalRequestAedAmount != null) vm.selectedPet.requestedAmount = saved.finalRequestAedAmount;
            notice("PET line item saved");
            loadVendors(false);
            vm.spendFormVisible = false;
            prepareProjects();
            vm.updateView(true);
            redraw();
          }, function (response) {
            noticeError(responseMessage(response, "Unable to save the PET line item."));
          });
          return;
        }
        if (type === "spend") {
          if (!validateSpendFormAmounts(vm.form)) return;
          vm.recalculateSpendForm();
          var demoSpendPayload = angular.extend({}, vm.form);
          demoSpendPayload.head = petProjectExpenseHead(vm.selectedProject) || demoSpendPayload.head;
          assignUniqueLineId(demoSpendPayload, vm.form);
          demoSpendPayload.units = parseNumericInput(demoSpendPayload.units);
          demoSpendPayload.unitPrice = parseNumericInput(demoSpendPayload.unitPrice);
          demoSpendPayload.foreignAmount = spendForeignAmount(demoSpendPayload);
          demoSpendPayload.exchangeRate = currencyRateToLocal(demoSpendPayload.currency, demoSpendPayload.exchangeRate);
          demoSpendPayload.aedAmount = spendAedAmount(demoSpendPayload);
          demoSpendPayload.contingencyPercent = parseNumericInput(demoSpendPayload.contingencyPercent);
          var oldSpend = demoSpendPayload.spendItemId && vm.selectedPet.spendItems.filter(function (item) { return item.spendItemId === demoSpendPayload.spendItemId; })[0];
          if (!validatePetRequestAmount(vm.selectedProject, vm.selectedPet, petFinalAedWithSpend(vm.selectedPet, demoSpendPayload))) return;
          if (oldSpend) angular.extend(oldSpend, demoSpendPayload);
          else { demoSpendPayload.spendItemId = Date.now(); vm.selectedPet.spendItems.push(demoSpendPayload); }
          vm.selectedPet.requestedAmount = vm.petFinalAed(vm.selectedPet);
          prepareProjects();
          vm.updateView();
          notice("PET line item saved");
        }
        if (type === "decision" && !vm.demo) {
          var decisionRoute = vm.modal.stage === "review" ? "review" : "approve";
          if (!vm.form.decision) { noticeError("Select a decision before recording this request."); return; }
          if ((vm.form.decision === "SendBack" || vm.form.decision === "RejectCancel") && !String(vm.form.comments || "").trim()) { noticeError("Comments / reason is required for this decision."); return; }
          if (vm.decisionCapexEditable() && !vm.form.budgetSourceId) { noticeError("Select a CapEx source before approval."); return; }
          var decisionPayload = { comments: vm.form.comments, decision: vm.form.decision, approve: vm.form.decision === "Approve" };
          if (vm.decisionCapexEditable()) decisionPayload.budgetSourceId = vm.form.budgetSourceId;
          var decisionItems = vm.modal.bulk ? vm.bulkDecisionItems.slice(0) : [{ project: vm.selectedProject, pet: vm.form }];
          vm.form.showDecisionSelectionError = vm.modal.bulk && !decisionItems.length;
          if (vm.form.showDecisionSelectionError) return;
          var projectIds = decisionItems.map(function (item) { return item.project && item.project.projectId; });
          $q.all(decisionItems.map(function (item) {
            return $http.post("api/portfolio/pets/" + item.pet.petId + "/" + decisionRoute, angular.copy(decisionPayload));
          })).then(function () {
            notice(vm.modal.bulk ? decisionItems.length + " PET decision(s) recorded" : "Decision recorded");
            vm.clearApprovalSelection();
            vm.close();
            refreshProjectsFromDatabase(projectIds);
          }, function (response) {
            noticeError(responseMessage(response, "Unable to record this decision."));
            refreshProjectsFromDatabase(projectIds);
          });
          return;
        }
        if (type === "decision") {
          if (!vm.form.decision) { noticeError("Select a decision before recording this request."); return; }
          if ((vm.form.decision === "SendBack" || vm.form.decision === "RejectCancel") && !String(vm.form.comments || "").trim()) { noticeError("Comments / reason is required for this decision."); return; }
          if (vm.decisionCapexEditable() && !vm.form.budgetSourceId) { noticeError("Select a CapEx source before approval."); return; }
          var demoDecisionItems = vm.modal.bulk ? vm.bulkDecisionItems.slice(0) : [{ project: vm.selectedProject, pet: vm.form }];
          vm.form.showDecisionSelectionError = vm.modal.bulk && !demoDecisionItems.length;
          if (vm.form.showDecisionSelectionError) return;
          demoDecisionItems.forEach(function (item) {
            var project = item.project || vm.selectedProject;
            var target = project.pets.filter(function (p) { return p.petId === item.pet.petId; })[0];
            if (!target) return;
            target.status = vm.form.decision === "SendBack" ? "Sent Back" : vm.form.decision === "RejectCancel" ? "Rejected" : vm.modal.stage === "review" ? "Pending Approval" : "Approved";
            project.status = target.status;
            if (target.status === "Pending Approval" && vm.form.budgetSourceId) {
              var reviewBudget = vm.selectedBudgetSource();
              project.budgetSourceId = vm.form.budgetSourceId;
              project.budgetType = "CAPEX";
              if (reviewBudget) project.budgetSource = reviewBudget.externalId;
            }
            if (target.status === "Approved") {
              if (vm.form.budgetSourceId) {
                var selectedBudget = vm.selectedBudgetSource();
                project.budgetSourceId = vm.form.budgetSourceId;
                project.budgetType = "CAPEX";
                if (selectedBudget) project.budgetSource = selectedBudget.externalId;
              }
              vm.metrics.petsApproved++;
              vm.metrics.petsOnTrack--;
              project.availableBudget -= target.requestedAmount;
            } else if (target.status === "Rejected") {
              vm.metrics.petsRejected++;
              vm.metrics.petsOnTrack--;
            }
            if (vm.modal.stage === "review") { target.reviewerEmail = vm.session.email; target.reviewedUtc = new Date(); }
            if (vm.modal.stage === "approve") target.approverEmail = vm.session.email;
          });
          prepareProjects();
          vm.updateView();
          notice(demoDecisionItems.length + " PET decision(s) recorded");
        }
        if (type === "budgetLine" && !vm.demo) {
          vm.onBudgetLinePetChange(true);
          if (!vm.selectedPet) { noticeError("Select a PET reference before saving the budget line."); return; }
          if (!saveAsDraft && !validateBudgetLineVendorSelection()) return;
          if (!saveAsDraft && !validateBudgetLineAmount()) return;
          if (saveAsDraft && parseNumericInput(vm.form.cost) < 0) { noticeError("Budget Line amount cannot be negative."); return; }
          var budgetLinePayload = angular.extend({}, vm.form, { petId: vm.selectedPet.petId, petReference: vm.form.petReference || vm.selectedPet.code, sourceSpendItemIds: collectSelectedBudgetLineSpendItemIds() });
          budgetLinePayload.saveAsDraft = saveAsDraft;
          var budgetLineProjectId = vm.selectedProject && vm.selectedProject.projectId;
          $http.post("api/portfolio/budget-lines", budgetLinePayload).then(function (response) {
            var saved = response.data || {};
            var budgetLineId = budgetLinePayload.budgetLineId || saved.budgetLineId || saved.BudgetLineId;
            uploadBudgetLineDocuments(budgetLineId).then(function () {
              notice(saveAsDraft ? "Budget line draft saved" : "Budget line saved");
              vm.close();
              loadDashboard().then(function () { return loadGlFunds(false); }).then(function () { if (budgetLineProjectId) refreshProjectPets(budgetLineProjectId, true); });
            }, function (uploadResponse) {
              noticeError(responseMessage(uploadResponse, "Budget line was saved, but document upload failed."));
            });
          }, function (response) {
            noticeError(responseMessage(response, "Unable to save the budget line."));
          });
          return;
        }
        if (type === "budgetLine") {
          vm.onBudgetLinePetChange(true);
          if (!vm.selectedPet) { noticeError("Select a PET reference before saving the budget line."); return; }
          if (!saveAsDraft && !validateBudgetLineVendorSelection()) return;
          if (!saveAsDraft && !validateBudgetLineAmount()) return;
          if (saveAsDraft && parseNumericInput(vm.form.cost) < 0) { noticeError("Budget Line amount cannot be negative."); return; }
          vm.form.petReference = vm.form.petReference || vm.selectedPet.code;
          vm.form.sourceSpendItemIds = collectSelectedBudgetLineSpendItemIds();
          vm.form.status = saveAsDraft ? "Draft" : sameStatus(vm.form.status, "Draft") ? "Active" : vm.form.status || "Active";
          var old =
            vm.form.budgetLineId &&
            vm.selectedPet.budgetLines.filter(function (x) {
              return x.budgetLineId === vm.form.budgetLineId;
            })[0];
          if (old) angular.extend(old, vm.form);
          else {
            vm.form.budgetLineId = Date.now();
            vm.form.invoices = [];
            vm.selectedPet.budgetLines.push(vm.form);
          }
          prepareProjects();
          vm.updateView();
          notice(saveAsDraft ? "Budget line draft saved" : "Budget line saved");
        }
        if (type === "invoice" && !vm.demo) {
          if (!saveAsDraft && !validateNumericInput(vm.form && vm.form.invoiceAmount, "Invoice amount", false)) return;
          if (saveAsDraft && parseNumericInput(vm.form && vm.form.invoiceAmount) < 0) { noticeError("Invoice amount cannot be negative."); return; }
          var directContractInvoice = vm.isOpexContract(vm.selectedProject);
          var invoicePayload = angular.extend({}, vm.form, {
            projectId: directContractInvoice ? vm.selectedProject.projectId : null,
            budgetLineId: directContractInvoice ? null : vm.selectedLine.budgetLineId,
            saveAsDraft: saveAsDraft,
          });
          invoicePayload.invoiceStatus = saveAsDraft ? "Draft" : sameStatus(invoicePayload.invoiceStatus, "Draft") ? (directContractInvoice ? "In Progress" : "Raised") : invoicePayload.invoiceStatus;
          invoicePayload.invoiceAmount = parseNumericInput(invoicePayload.invoiceAmount);
          invoicePayload.invoiceDate = dateApiValue(invoicePayload.invoiceDate);
          invoicePayload.paymentDate = dateApiValue(invoicePayload.paymentDate);
          invoicePayload.vendorSubmissionDate = dateApiValue(invoicePayload.vendorSubmissionDate);
          var invoiceProjectId = vm.selectedProject && vm.selectedProject.projectId;
          $http.post("api/portfolio/invoices", invoicePayload).then(function (response) {
            var saved = response.data || {};
            var invoiceId = invoicePayload.invoiceId || saved.invoiceId || saved.InvoiceId;
            uploadInvoiceDocument(invoiceId).then(function () {
              notice(saveAsDraft ? "Invoice draft saved" : "Invoice saved");
              vm.close();
              loadDashboard().then(function () { if (invoiceProjectId) refreshProjectPets(invoiceProjectId, true); });
            }, function (uploadResponse) {
              noticeError(responseMessage(uploadResponse, "Invoice was saved, but document upload failed."));
            });
          }, function (response) {
            noticeError(responseMessage(response, "Unable to save the invoice."));
          });
          return;
        }
        if (type === "invoice") {
          if (!saveAsDraft && !validateNumericInput(vm.form && vm.form.invoiceAmount, "Invoice amount", false)) return;
          if (saveAsDraft && parseNumericInput(vm.form && vm.form.invoiceAmount) < 0) { noticeError("Invoice amount cannot be negative."); return; }
          vm.form.invoiceAmount = parseNumericInput(vm.form.invoiceAmount);
          vm.form.invoiceStatus = saveAsDraft ? "Draft" : sameStatus(vm.form.invoiceStatus, "Draft") ? (vm.isOpexContract(vm.selectedProject) ? "In Progress" : "Raised") : vm.form.invoiceStatus;
          var invoiceList = vm.selectedLine ? vm.selectedLine.invoices : vm.selectedProject.invoices;
          var oldInvoice =
            vm.form.invoiceId &&
            invoiceList.filter(function (x) {
              return x.invoiceId === vm.form.invoiceId;
            })[0];
          if (oldInvoice) angular.extend(oldInvoice, vm.form);
          else {
            vm.form.invoiceId = Date.now();
            invoiceList.push(vm.form);
            if (!saveAsDraft) {
              vm.metrics.invoicesRaised++;
              vm.metrics.invoicesOutstanding++;
            }
          }
          prepareProjects();
          vm.updateView();
          notice(saveAsDraft ? "Invoice draft saved" : "Invoice saved");
        }
        if (type === "budgetSource") {
          var sourceForm = vm.form || {};
          if (sourceForm.budgetType !== "CAPEX" && sourceForm.budgetType !== "OPEX") { noticeError("Budget Type is required."); return; }
          var sourceId = String(sourceForm.externalId || "").trim();
          if (!sourceId) { noticeError("ID is required."); return; }
          if (sourceId.length > 100) { noticeError("ID cannot exceed 100 characters."); return; }
          var description = String(sourceForm.description || "").trim();
          if (!description) { noticeError("Description is required."); return; }
          var sourcePayload = { budgetType: sourceForm.budgetType, externalId: sourceId, description: description };
          for (var fieldIndex = 0; fieldIndex < vm.budgetSourceAmountFields.length; fieldIndex++) {
            var field = vm.budgetSourceAmountFields[fieldIndex];
            if (!validateNumericInput(sourceForm[field.key], field.label, !field.required)) return;
            sourcePayload[field.key] = blankNumericInput(sourceForm[field.key]) ? null : parseNumericInput(sourceForm[field.key]);
          }
          if (sourcePayload.budget < 0) { noticeError("Budget must be zero or greater."); return; }
          var duplicateSource = (vm.budgets || []).some(function (b) { return b.budgetType === sourcePayload.budgetType && String(b.externalId || "").trim().toUpperCase() === sourceId.toUpperCase(); });
          if (duplicateSource) { noticeError(sourcePayload.budgetType + " source " + sourceId + " already exists. Edit it from the register or use Synchronize CSV."); return; }
          if (vm.demo) { noticeError("Connect to the server to add budget sources."); return; }
          $http.post("api/portfolio/budgets", sourcePayload).then(function () {
            notice(sourcePayload.budgetType + " source " + sourceId + " added");
            vm.close();
            loadDashboard();
          }, function (response) { noticeError(responseMessage(response, "Unable to add the budget source.")); });
          return;
        }
        if (type === "budget") {
          if (!validateBudgetSourceAmounts(vm.form)) return;
          vm.form.description = String(vm.form.description || "").trim();
          if (!vm.form.description) { noticeError("Description is required."); return; }
          var currentBudget = vm.selectedBudget ? parseNumericInput(vm.selectedBudget.budget) : parseNumericInput(vm.form.budget);
          var currentAvailable = vm.selectedBudget ? parseNumericInput(vm.selectedBudget.availableBudget) : parseNumericInput(vm.form.availableBudget);
          vm.form.budget = parseNumericInput(vm.form.budget);
          vm.form.utilization = parseNumericInput(vm.form.utilization);
          vm.form.actualUtilization = parseNumericInput(vm.form.actualUtilization);
          vm.form.availableBudget = parseNumericInput(vm.form.availableBudget);
          vm.form.lockedAmount = parseNumericInput(vm.form.lockedAmount);
          vm.form.netBalance = parseNumericInput(vm.form.netBalance);
          var savedBudget = angular.copy(vm.form);
          savedBudget.availableBudget = currentAvailable + (savedBudget.budget - currentBudget);
          if (savedBudget.availableBudget < 0) { noticeError("Budget cannot be below the amount already utilized or reserved."); return; }
          if (vm.demo) {
            angular.extend(vm.selectedBudget, savedBudget);
            vm.updateBudgetView(true);
            notice("Budget source updated");
          } else {
            $http.put("api/portfolio/budgets/" + vm.form.budgetSourceId, vm.form).then(function () {
              angular.extend(vm.selectedBudget, savedBudget);
              vm.updateBudgetView(true);
              notice("Budget source updated");
              vm.close();
              redraw();
            }, function (response) { noticeError(responseMessage(response, "Unable to update budget source.")); });
            return;
          }
        }
        if (type === "currency") {
          if (!vm.form || !String(vm.form.code || "").trim()) { noticeError("Currency code is required."); return; }
          if (!String(vm.form.name || "").trim()) { noticeError("Currency name is required."); return; }
          if (!validateNumericInput(vm.form.rateToLocal, "Rate to local", false)) return;
          vm.form.code = String(vm.form.code || "").trim().toUpperCase();
          vm.form.name = String(vm.form.name || "").trim();
          vm.form.rateToLocal = parseNumericInput(vm.form.rateToLocal);
          if (vm.demo) {
            if (vm.selectedCurrency) angular.extend(vm.selectedCurrency, vm.form);
            else { vm.form.currencyId = Date.now(); vm.currencies.push(vm.form); }
            vm.updateCurrencyView(true);
            notice("Currency saved");
          } else {
            $http.post("api/portfolio/currencies", vm.form).then(function (response) {
              var saved = response.data || vm.form;
              if (vm.selectedCurrency) angular.extend(vm.selectedCurrency, saved);
              else vm.currencies.push(saved);
              vm.updateCurrencyView(true);
              notice("Currency saved");
              vm.close();
              redraw();
            }, function (response) { noticeError(responseMessage(response, "Unable to save currency.")); });
            return;
          }
        }
        if (type === "vendor") {
          if (!vm.form || !String(vm.form.name || "").trim()) { noticeError("Vendor name is required."); return; }
          vm.form.name = String(vm.form.name || "").trim();
          if (!validateVendorDuplicate(vm.form)) return;
          if (vm.demo) {
            if (vm.selectedVendor) angular.extend(vm.selectedVendor, vm.form);
            else { vm.form.vendorId = Date.now(); vm.vendors.push(vm.form); }
            vm.updateVendorView(true);
            notice("Vendor saved");
          } else {
            $http.post("api/portfolio/vendors", vm.form).then(function (response) {
              var saved = response.data || vm.form;
              if (vm.selectedVendor) angular.extend(vm.selectedVendor, saved);
              else vm.vendors.push(saved);
              vm.updateVendorView(true);
              notice("Vendor saved");
              vm.close();
              redraw();
            }, function (response) { noticeError(responseMessage(response, "Unable to save vendor.")); });
            return;
          }
        }
        if (type === "platform") {
          if (!vm.form || !String(vm.form.name || "").trim()) { noticeError("Platform name is required."); return; }
          vm.form.name = String(vm.form.name || "").trim();
          vm.form.description = String(vm.form.description || "").trim();
          vm.form.department = normalizeDepartmentOption(vm.form.department) || null;
          if (vm.form.name.length > 200) { noticeError("Platform name cannot exceed 200 characters."); return; }
          if (vm.form.description.length > 500) { noticeError("Description cannot exceed 500 characters."); return; }
          if (!validatePlatformDuplicate(vm.form)) return;
          if (vm.demo) {
            if (vm.selectedPlatform) angular.extend(vm.selectedPlatform, vm.form);
            else { vm.form.platformId = Date.now(); vm.form.contractCount = 0; vm.platforms.push(vm.form); }
            vm.updatePlatformView(true);
            notice("Platform saved");
          } else {
            var isNewPlatform = !vm.selectedPlatform;
            $http.post("api/portfolio/platforms", vm.form).then(function (response) {
              var saved = response.data || vm.form;
              if (vm.selectedPlatform) angular.extend(vm.selectedPlatform, saved);
              else vm.platforms.push(saved);
              vm.updatePlatformView(true);
              notice(isNewPlatform ? "Platform " + saved.name + " added" : "Platform " + saved.name + " updated");
              vm.close();
              redraw();
            }, function (response) { noticeError(responseMessage(response, "Unable to save platform.")); });
            return;
          }
        }
        if (type === "gl") {
          if (!vm.form || !String(vm.form.glNumber || "").trim()) { noticeError("GL Number is required."); return; }
          if (!String(vm.form.glName || "").trim()) { noticeError("GL Description/Name is required."); return; }
          if (!validateNumericInput(vm.form.fundAmount, "Fund Amount", false)) return;
          vm.form.glNumber = normalizedGlNumber(vm.form.glNumber);
          vm.form.glName = String(vm.form.glName || "").trim();
          vm.form.fundAmount = parseNumericInput(vm.form.fundAmount);
          if (!validateGlDuplicate(vm.form)) return;
          if (vm.demo) {
            vm.form.reservedAmount = vm.form.reservedAmount || 0;
            vm.form.availableBalance = Math.max(vm.form.fundAmount - vm.form.reservedAmount, 0);
            if (vm.selectedGlFundItem) angular.extend(vm.selectedGlFundItem, vm.form);
            else { vm.form.glFundId = Date.now(); vm.form.createdUtc = new Date(); vm.form.createdBy = vm.session.email; vm.glFunds.push(vm.form); }
            vm.updateGlView(true);
            notice("GL saved");
          } else {
            $http.post("api/portfolio/gl-funds", vm.form).then(function (response) {
              var saved = response.data || vm.form;
              if (vm.selectedGlFundItem) angular.extend(vm.selectedGlFundItem, saved);
              else vm.glFunds.push(saved);
              vm.updateGlView(true);
              notice("GL saved");
              vm.close();
              redraw();
            }, function (response) { noticeError(responseMessage(response, "Unable to save GL.")); });
            return;
          }
        }
        if (type === "upload" && vm.modal.kind !== "attachment" && vm.modal.kind !== "sources" && !vm.demo) {
          var item = vm.form.item;
          var kind = vm.modal.kind;
          var parentId = kind === "pet" ? item.projectId : kind === "budget" ? item.petId : kind === "invoice" ? item.budgetLineId : kind === "contractInvoice" ? item.projectId : null;
          if (!parentId) { noticeError("Unable to determine where to import these rows."); return; }
          if (kind === "pet") {
            if (!validatePetUploadRows(true)) return;
            saveProjectBudgetSelectionIfNeeded(item).then(function () {
              savePetUploadRows(parentId, function () { refreshProjectPets(parentId, true); });
            }, function (response) { if (!response || !response.handled) noticeError(responseMessage(response, "Unable to save the project budget selection.")); });
            return;
          }
          runBulkImport(kind, parentId, function () {
            if (vm.selectedProject) refreshProjectPets(vm.selectedProject.projectId, true);
          });
          return;
        }
        if (type === "upload" && vm.modal.kind === "sources" && !vm.demo) {
          var sourceFiles = vm.uploadFiles || (vm.uploadFile ? [vm.uploadFile] : []);
          if (!sourceFiles.length) { noticeError("Choose the CAPEX/OPEX CSV or Excel file first."); return; }
          var sourceData = new FormData();
          sourceFiles.forEach(function (file) { sourceData.append("file", file); });
          $http.post("api/portfolio/budgets/sync", sourceData, { transformRequest: angular.identity, headers: { "Content-Type": undefined } }).then(function (response) {
            notice(((response.data && response.data.imported) || 0) + " budget source(s) synchronized.");
            vm.close();
            loadDashboard();
          }, function (response) {
            noticeError(responseMessage(response, "Unable to synchronize the CAPEX/OPEX file."));
          });
          return;
        }
        if (type === "upload" && vm.modal.kind === "attachment" && !vm.demo) {
          var pet = vm.form.item;
          var files = vm.uploadFiles || (vm.uploadFile ? [vm.uploadFile] : []);
          if (!pet || !pet.petId) { noticeError("Unable to determine the PET request for this document."); return; }
          if (!files.length) { noticeError("Choose at least one supporting document first."); return; }
          uploadAttachments("PET", pet.petId, files).then(function () {
            notice(files.length + " supporting document(s) uploaded.");
            vm.close();
            if (vm.selectedProject) refreshProjectPets(vm.selectedProject.projectId, true);
            else loadDashboard();
          }, function (response) {
            noticeError(responseMessage(response, "Unable to upload the supporting document."));
          });
          return;
        }
        if (type === "upload") notice("File accepted for validation");
        vm.close();
        redraw();
      };
      var toastTimer;
      function notice(message) {
        if (toastTimer) $timeout.cancel(toastTimer);
        vm.toast = message;
        vm.toastIsError = false;
        toastTimer = $timeout(function () {
          vm.toast = "";
        }, 3000);
      }
      function noticeError(message) {
        if (toastTimer) $timeout.cancel(toastTimer);
        vm.toast = message;
        vm.toastIsError = true;
        toastTimer = $timeout(function () {
          vm.toast = "";
          vm.toastIsError = false;
        }, 5000);
      }
      vm.dismissToast = function () {
        if (toastTimer) $timeout.cancel(toastTimer);
        vm.toast = "";
        vm.toastIsError = false;
      };
      function closestFormFieldOwner(element, form) {
        var current = element && element.parentElement;
        while (current && current !== form) {
          var tagName = String(current.tagName || "").toLowerCase();
          if (tagName === "label" || tagName === "td") return current;
          if (current.classList && current.classList.contains("upload-zone")) return current;
          current = current.parentElement;
        }
        return null;
      }
      function requiredFieldVisible(element, form) {
        var current = element && element.parentElement;
        while (current && current !== form) {
          if (current.classList && current.classList.contains("ng-hide")) return false;
          var style = window.getComputedStyle ? window.getComputedStyle(current) : null;
          if (style && (style.display === "none" || style.visibility === "hidden")) return false;
          current = current.parentElement;
        }
        return true;
      }
      function requiredFieldMissingValue(element, form) {
        var type = String(element.type || "").toLowerCase();
        if (type === "checkbox") return !element.checked;
        if (type === "radio") {
          var radios = form.querySelectorAll('input[type="radio"]');
          for (var radioIndex = 0; radioIndex < radios.length; radioIndex++) {
            if (radios[radioIndex].name === element.name && radios[radioIndex].checked) return false;
          }
          return true;
        }
        if (type === "file") return !element.files || !element.files.length;
        if (String(element.tagName).toLowerCase() === "select" && element.multiple) {
          for (var optionIndex = 0; optionIndex < element.options.length; optionIndex++) {
            if (element.options[optionIndex].selected && element.options[optionIndex].value !== "") return false;
          }
          return true;
        }
        return !String(element.value == null ? "" : element.value).trim();
      }
      function requiredFieldLabel(element, owner) {
        var label = element.getAttribute("aria-label") || element.getAttribute("placeholder") || "";
        if (!label && owner && String(owner.tagName).toLowerCase() === "label") {
          var copy = owner.cloneNode(true);
          var removeNodes = copy.querySelectorAll("input,select,textarea,button,svg,.required-indicator,.field-validation-message,.select2-container,.file-field > span");
          for (var removeIndex = removeNodes.length - 1; removeIndex >= 0; removeIndex--) {
            if (removeNodes[removeIndex].parentNode) removeNodes[removeIndex].parentNode.removeChild(removeNodes[removeIndex]);
          }
          label = copy.textContent || "";
        }
        if (!label && owner && String(owner.tagName).toLowerCase() === "td") {
          var table = owner.parentElement;
          while (table && String(table.tagName).toLowerCase() !== "table") table = table.parentElement;
          var header = table && table.querySelector("thead tr");
          label = header && header.cells[owner.cellIndex] ? header.cells[owner.cellIndex].textContent : "";
        }
        label = String(label || "").replace(/\s+/g, " ").trim();
        return label.replace(/\s*\*\s*$/, "");
      }
      function addRequiredIndicator(owner, control) {
        if (directRequiredIndicator(owner)) return;
        var children = owner.children || [];
        var indicator = document.createElement("span");
        indicator.className = "required-indicator";
        indicator.setAttribute("data-required-indicator", "true");
        indicator.setAttribute("aria-hidden", "true");
        indicator.textContent = " *";
        if (String(owner.tagName).toLowerCase() === "label") {
          var heading = null;
          for (var headingIndex = 0; headingIndex < children.length; headingIndex++) {
            if (children[headingIndex].classList && children[headingIndex].classList.contains("required-label-heading")) {
              heading = children[headingIndex];
              break;
            }
          }
          if (!heading) {
            heading = document.createElement("span");
            heading.className = "required-label-heading";
            var boundary = control;
            while (boundary && boundary.parentNode !== owner) boundary = boundary.parentNode;
            var node = owner.firstChild;
            while (node && node !== boundary) {
              var next = node.nextSibling;
              var tagName = node.nodeType === 1 ? String(node.tagName).toLowerCase() : "";
              if (node.nodeType === 3 || /^(span|small|strong|em|b|i)$/.test(tagName)) heading.appendChild(node);
              node = next;
            }
            if (boundary) owner.insertBefore(heading, boundary);
            else owner.insertBefore(heading, owner.firstChild);
          }
          heading.appendChild(indicator);
        } else owner.appendChild(indicator);
      }
      function directRequiredIndicator(owner) {
        var children = owner.children || [];
        for (var childIndex = 0; childIndex < children.length; childIndex++) {
          if (children[childIndex].classList && children[childIndex].classList.contains("required-indicator") && children[childIndex].getAttribute("data-required-indicator") === "true") return children[childIndex];
          if (children[childIndex].classList && children[childIndex].classList.contains("required-label-heading")) {
            var headingIndicators = children[childIndex].querySelectorAll(".required-indicator[data-required-indicator='true']");
            if (headingIndicators.length) return headingIndicators[0];
          }
        }
        return null;
      }
      function syncRequiredIndicators(root) {
        var forms = root && root.nodeType === 1 ? [root] : (root || document).querySelectorAll("form");
        Array.prototype.forEach.call(forms, function (form) {
          var requiredLabels = [];
          var requiredHeaders = [];
          var requiredUploadHeadings = [];
          var controls = form.querySelectorAll("input,select,textarea");
          Array.prototype.forEach.call(controls, function (control) {
            if (!control.required || control.disabled || String(control.type || "").toLowerCase() === "hidden" || !requiredFieldVisible(control, form)) return;
            var owner = closestFormFieldOwner(control, form);
            if (!owner) return;
            if (String(owner.tagName).toLowerCase() === "label") {
              if (requiredLabels.indexOf(owner) < 0) requiredLabels.push(owner);
              addRequiredIndicator(owner, control);
              return;
            }
            if (owner.classList && owner.classList.contains("upload-zone")) {
              var heading = owner.querySelector("h3") || owner;
              if (requiredUploadHeadings.indexOf(heading) < 0) requiredUploadHeadings.push(heading);
              addRequiredIndicator(heading, null);
              return;
            }
            if (requiredHeaders.indexOf(owner) < 0) requiredHeaders.push(owner);
            var table = owner.parentElement;
            while (table && String(table.tagName).toLowerCase() !== "table") table = table.parentElement;
            var headerRow = table && table.querySelector("thead tr");
            var header = headerRow && headerRow.cells[owner.cellIndex];
            if (header) addRequiredIndicator(header, null);
          });
          Array.prototype.forEach.call(form.querySelectorAll("label"), function (label) {
            var indicator = directRequiredIndicator(label);
            if (indicator && requiredLabels.indexOf(label) < 0 && indicator.parentNode) indicator.parentNode.removeChild(indicator);
          });
          Array.prototype.forEach.call(form.querySelectorAll("th"), function (header) {
            var indicator = directRequiredIndicator(header);
            if (indicator && requiredHeaders.length) {
              var isRequiredHeader = false;
              requiredHeaders.forEach(function (cell) {
                var table = cell.parentElement;
                while (table && String(table.tagName).toLowerCase() !== "table") table = table.parentElement;
                var headerRow = table && table.querySelector("thead tr");
                if (headerRow && headerRow.cells[cell.cellIndex] === header) isRequiredHeader = true;
              });
              if (!isRequiredHeader && indicator.parentNode) indicator.parentNode.removeChild(indicator);
            } else if (indicator && !requiredHeaders.length) {
              if (indicator.parentNode) indicator.parentNode.removeChild(indicator);
            }
          });
          Array.prototype.forEach.call(form.querySelectorAll(".upload-zone h3"), function (heading) {
            var indicator = directRequiredIndicator(heading);
            if (indicator && requiredUploadHeadings.indexOf(heading) < 0 && indicator.parentNode) indicator.parentNode.removeChild(indicator);
          });
        });
      }
      function requiredFieldErrorOwner(control, form) {
        return closestFormFieldOwner(control, form) || control.parentElement;
      }
      function setRequiredFieldError(control, form, message) {
        var owner = requiredFieldErrorOwner(control, form);
        control.classList.add("required-invalid");
        control.setAttribute("aria-invalid", "true");
        if (!owner) return;
        owner.classList.add("required-invalid");
        var error = owner.querySelector(".required-validation-message");
        if (!error) {
          error = document.createElement("span");
          error.className = "field-validation-message required-validation-message";
          error.setAttribute("role", "alert");
          owner.appendChild(error);
        }
        error.textContent = message;
      }
      function clearRequiredFieldErrorForControl(control, form) {
        control.classList.remove("required-invalid");
        control.removeAttribute("aria-invalid");
        var owner = requiredFieldErrorOwner(control, form);
        if (!owner || owner.querySelector(".required-invalid")) return;
        owner.classList.remove("required-invalid");
        var errors = owner.querySelectorAll(".required-validation-message");
        for (var errorIndex = errors.length - 1; errorIndex >= 0; errorIndex--) {
          if (errors[errorIndex].parentNode) errors[errorIndex].parentNode.removeChild(errors[errorIndex]);
        }
      }
      function validateRequiredFields(form) {
        if (!form) return true;
        syncRequiredIndicators(form);
        var invalidFields = [];
        Array.prototype.forEach.call(form.querySelectorAll("input,select,textarea"), function (control) {
          if (!control.required || control.disabled || String(control.type || "").toLowerCase() === "hidden" || !requiredFieldVisible(control, form)) {
            clearRequiredFieldErrorForControl(control, form);
            return;
          }
          var missing = requiredFieldMissingValue(control, form);
          var invalid = missing || (control.willValidate && control.validity && !control.validity.valid);
          if (!invalid) {
            clearRequiredFieldErrorForControl(control, form);
            return;
          }
          invalidFields.push(control);
          var owner = requiredFieldErrorOwner(control, form);
          var label = requiredFieldLabel(control, owner);
          var message = missing ? (String(control.tagName).toLowerCase() === "select" || /^(checkbox|radio)$/.test(String(control.type || "").toLowerCase()) ? "Select " + (label || "a value") + "." : (label || "This field") + " is required.") : control.validationMessage || (label || "This field") + " is invalid.";
          setRequiredFieldError(control, form, message);
        });
        if (!invalidFields.length) return true;
        var firstInvalid = invalidFields[0];
        var firstOwner = requiredFieldErrorOwner(firstInvalid, form);
        if (firstOwner && firstOwner.scrollIntoView) firstOwner.scrollIntoView();
        var focusTarget = firstInvalid;
        if (firstInvalid.classList.contains("select2-hidden-accessible") && firstOwner) {
          focusTarget = firstOwner.querySelector(".select2-selection") || firstInvalid;
        }
        if (focusTarget && focusTarget.focus) focusTarget.focus();
        return false;
      }
      function clearRequiredFieldError(event) {
        var control = event.target;
        if (!control || !/^(INPUT|SELECT|TEXTAREA)$/.test(String(control.tagName || "")) || !control.classList.contains("required-invalid")) return;
        var form = control.form;
        var current = control.parentElement;
        while (!form && current && current !== document.body) {
          if (current.classList && current.classList.contains("pet-row-card")) form = current;
          current = current.parentElement;
        }
        if (!form || requiredFieldMissingValue(control, form) || (control.willValidate && control.validity && !control.validity.valid)) return;
        clearRequiredFieldErrorForControl(control, form);
      }
      document.addEventListener("input", clearRequiredFieldError, true);
      document.addEventListener("change", clearRequiredFieldError, true);
      var iconTimer;
      function redraw() {
        if (iconTimer) $timeout.cancel(iconTimer);
        iconTimer = $timeout(function () {
          angular.element(document.querySelectorAll('select[ng-model$="yearlyRecurrence"]')).removeAttr("required");
          Array.prototype.forEach.call(document.querySelectorAll('input[ng-model="row.vendor"], input[ng-model="vm.form.vendor"], input[ng-model="vm.form.vendorName"]'), function (input) { input.setAttribute("list", input.getAttribute("data-vendor-list") || "vendor-suggestions"); });
          Array.prototype.forEach.call(document.querySelectorAll('input[ng-model="item.budgetLineVendor"]'), function (input) { input.readOnly = true; input.setAttribute("tabindex", "-1"); });
          syncRequiredIndicators(document);
          refreshIcons();
          $timeout(refreshIcons, 60, false);
        }, 0, false);
      }
      function refreshIcons() {
        if (window.lucide) window.lucide.createIcons({ attrs: { "stroke-width": 1.8 } });
      }
      var iconRefreshScheduled = false;
      var requiredIndicatorRefreshScheduled = false;
      function scheduleRequiredIndicatorRefresh() {
        if (requiredIndicatorRefreshScheduled) return;
        requiredIndicatorRefreshScheduled = true;
        var refresh = function () {
          requiredIndicatorRefreshScheduled = false;
          syncRequiredIndicators(document);
        };
        if (window.requestAnimationFrame) window.requestAnimationFrame(refresh);
        else $timeout(refresh, 0, false);
      }
      function scheduleIconRefresh() {
        if (iconRefreshScheduled) return;
        iconRefreshScheduled = true;
        var refresh = function () {
          iconRefreshScheduled = false;
          refreshIcons();
        };
        if (window.requestAnimationFrame) window.requestAnimationFrame(refresh);
        else $timeout(refresh, 0, false);
      }
      function hasLucidePlaceholder(node) {
        if (!node || node.nodeType !== 1) return false;
        if (String(node.tagName).toLowerCase() === "i" && node.hasAttribute("data-lucide")) return true;
        return !!(node.querySelector && node.querySelector("i[data-lucide]"));
      }
      if (window.MutationObserver && document.body) {
        var lucideObserver = new window.MutationObserver(function (records) {
          var requiredChanged = false;
          for (var recordIndex = 0; recordIndex < records.length; recordIndex++) {
            var record = records[recordIndex];
            if (record.type === "attributes" && record.attributeName === "required") requiredChanged = true;
            if (record.type === "childList" && record.addedNodes.length) requiredChanged = true;
            if (record.type === "attributes" && hasLucidePlaceholder(record.target)) {
              scheduleIconRefresh();
            }
            for (var nodeIndex = 0; nodeIndex < record.addedNodes.length; nodeIndex++) {
              if (hasLucidePlaceholder(record.addedNodes[nodeIndex])) {
                scheduleIconRefresh();
              }
            }
          }
          if (requiredChanged) scheduleRequiredIndicatorRefresh();
        });
        lucideObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-lucide", "required"] });
      }
      syncRequiredIndicators(document);
      function loadDashboard() {
        return $http.get("api/portfolio/dashboard", { params: { _: Date.now() } }).then(function (response) {
          var data = response.data || {};
          vm.demo = false;
          vm.metrics = (data.metrics && data.metrics[0]) || vm.metrics;
          mergeProjects(data.projects || []);
          mergeApprovalPets(data.approvalPets || []);
          vm.budgets = data.budgets || [];
          vm.budgetSourcesLoaded = true;
          vm.jira = data.jira || [];
          vm.budgetUsage = data.budgetUsage || [];
          vm.budgetInvoiceUsage = data.budgetInvoiceUsage || [];
          vm.delegators = data.delegators || [];
          updateNavigation();
          vm.nonProjectBudgetUsage = data.nonProjectBudgetUsage || [];
          vm.nonProjectOpex = data.nonProjectOpex || [];
          refreshSelectedBudgetUsageRows();
          prepareProjects();
          vm.updateView(true);
          vm.updateReportView();
          $q.all([loadApprovalMonitoring(), loadVendor360Lines(), loadVendorInvoices()]).then(function () { vm.updateVendorSpendView(true); vm.updateReportProjectView(true); vm.updateExpenditureReport(); redraw(); });
          redraw();
        }, function (response) {
          if (response && response.status === 401) vm.signOut();
          else noticeError("Unable to refresh transactions.");
          redraw();
          return $q.reject(response);
        });
      }
      // Preserves existing project objects (and their expanded/pets/petsLoaded state) instead of
      // replacing the whole array, so re-loading the dashboard after a save doesn't collapse rows
      // the user already had open.
      function mergeProjects(freshList) {
        var existingById = {};
        vm.projects.forEach(function (p) { existingById[p.projectId] = p; });
        vm.projects = freshList.map(function (fresh) {
          var existing = existingById[fresh.projectId];
          if (existing) { angular.extend(existing, fresh); return existing; }
          return fresh;
        });
      }
      function mergeApprovalPets(pets) {
        var projectsById = {};
        vm.projects.forEach(function (project) { projectsById[project.projectId] = project; });
        (pets || []).forEach(function (pet) {
          var project = projectsById[pet.projectId];
          if (!project) return;
          if (typeof project.petsLoaded === "undefined") project.petsLoaded = false;
          project.pets = project.pets || [];
          var existing = project.pets.filter(function (item) { return item.petId === pet.petId; })[0];
          if (existing) angular.extend(existing, pet);
          else project.pets.push(pet);
        });
      }
      function loadRoles(showError) {
        if (!vm.hasRole("Admin") || vm.demo) return $q.when();
        return $http.get("api/portfolio/roles").then(function (response) {
          var data = response.data || {};
          vm.availableManagedRoles = (data.roles || vm.availableManagedRoles).filter(function (role) { return role !== "Master"; });
          vm.roleUsers = normalizeRoleUsers(data.users || []);
          vm.updateRoleView();
          redraw();
        }, function (response) {
          if (showError || vm.tab === "roles") noticeError(responseMessage(response, "Unable to load role management."));
        });
      }
      function loadCurrencies(showError) {
        if (vm.demo) { vm.updateCurrencyView(true); return $q.when(); }
        return $http.get("api/portfolio/currencies").then(function (response) {
          vm.currencies = response.data || [];
          vm.updateCurrencyView(true);
          redraw();
        }, function (response) {
          if (showError || vm.tab === "currencies") noticeError(responseMessage(response, "Unable to load currencies."));
        });
      }
      function loadUserDirectory() {
        var form = vm.form;
        function keepCurrentSelections() {
          ["accountableExecLead", "accountableExec", "smeLead"].forEach(function (key) {
            var name = String(form[key] || "").trim();
            if (name && !vm.userDirectory.some(function (u) { return u.displayName === name; })) vm.userDirectory.push({ displayName: name, email: "" });
          });
          redraw();
          $timeout(function () { window.jQuery("select[falcon-select2]").trigger("change.select2"); }, 0, false);
        }
        vm.userDirectory = vm.userDirectory || [];
        keepCurrentSelections();
        if (vm.demo) return $q.when();
        return $http.get("api/portfolio/user-directory").then(function (response) {
          vm.userDirectory = response.data || [];
          keepCurrentSelections();
        }, function (response) {
          noticeError(responseMessage(response, "Unable to load the user list."));
        });
      }
      vm.userDirectoryLabel = function (user) { return user.email ? user.displayName + " · " + user.email : user.displayName; };
      vm.personDisplayName = function (value) {
        var identity = String(value || "").trim();
        if (!identity) return "";
        var user = (vm.userDirectory || []).filter(function (candidate) {
          return sameEmail(candidate.email, identity) || sameName(candidate.displayName, identity);
        })[0];
        return user && user.displayName ? user.displayName : identity;
      };
      function loadVendors(showError) {
        if (vm.demo) { vm.updateVendorView(true); return $q.when(); }
        return $http.get("api/portfolio/vendors").then(function (response) {
          vm.vendors = response.data || [];
          vm.updateVendorView(true);
          redraw();
        }, function (response) {
          if (showError || vm.tab === "vendors") noticeError(responseMessage(response, "Unable to load vendors."));
        });
      }
      function loadPlatforms(showError) {
        if (vm.demo) { vm.updatePlatformView(true); return $q.when(); }
        return $http.get("api/portfolio/platforms").then(function (response) {
          vm.platforms = response.data || [];
          vm.updatePlatformView(true);
          vm.updateReportProjectView(true);
          redraw();
        }, function (response) {
          if (showError || vm.tab === "platforms") noticeError(responseMessage(response, "Unable to load platforms."));
        });
      }
      function validatePlatformDuplicate(platform) {
        var name = String(platform && platform.name || "").trim().toLowerCase();
        var platformId = platform && platform.platformId;
        var duplicate = (vm.platforms || []).filter(function (item) {
          return item && String(item.name || "").trim().toLowerCase() === name && (!platformId || String(item.platformId) !== String(platformId));
        })[0];
        if (duplicate) { noticeError("Platform already exists."); return false; }
        return true;
      }
      function loadGlFunds(showError) {
        if (vm.demo) { vm.updateGlView(true); return $q.when(); }
        return $http.get("api/portfolio/gl-funds").then(function (response) {
          vm.glFunds = response.data || [];
          vm.updateGlView(true);
          redraw();
        }, function (response) {
          if (showError || vm.tab === "gl") noticeError(responseMessage(response, "Unable to load GL funding."));
        });
      }
      function normalizedVendorName(value) {
        return String(value || "").trim().toLowerCase();
      }
      function validateVendorDuplicate(vendor) {
        var name = normalizedVendorName(vendor && vendor.name);
        var vendorId = vendor && vendor.vendorId;
        var duplicate = (vm.vendors || []).filter(function (item) {
          return item && normalizedVendorName(item.name) === name && (!vendorId || String(item.vendorId) !== String(vendorId));
        })[0];
        if (duplicate) { noticeError("Vendor already exists."); return false; }
        return true;
      }
      function normalizedGlNumber(value) {
        value = String(value || "").trim();
        return value === "__NO_GL__" ? "" : value.toUpperCase();
      }
      function validateGlDuplicate(gl) {
        var glNumber = normalizedGlNumber(gl && gl.glNumber);
        var glFundId = gl && gl.glFundId;
        var duplicate = (vm.glFunds || []).filter(function (item) {
          return item && normalizedGlNumber(item.glNumber) === glNumber && (!glFundId || String(item.glFundId) !== String(glFundId));
        })[0];
        if (duplicate) { noticeError("GL Number already exists."); return false; }
        return true;
      }
      vm.activeGlFunds = function () {
        var selected = normalizedGlNumber(vm.form && vm.form.glNumber);
        return (vm.glFunds || []).filter(function (gl) { return gl && (gl.isActive || normalizedGlNumber(gl.glNumber) === selected); });
      };
      vm.selectedGlFund = function () {
        var glNumber = normalizedGlNumber(vm.form && vm.form.glNumber);
        return (vm.glFunds || []).filter(function (gl) { return normalizedGlNumber(gl.glNumber) === glNumber; })[0] || null;
      };
      function normalizeRoleUsers(users) {
        return users.map(function (user) {
          var roles = String(user.roles || user.Roles || "").split(",").filter(Boolean);
          user.userId = user.userId || user.UserId;
          user.email = user.email || user.Email || "";
          user.displayName = user.displayName || user.DisplayName || "";
          user.isActive = typeof user.isActive === "boolean" ? user.isActive : !!user.IsActive;
          user.portalAccess = typeof user.portalAccess === "boolean" ? user.portalAccess : !!user.PortalAccess;
          user.roleNames = roles.slice();
          user.roleMap = {};
          roles.forEach(function (role) { user.roleMap[role] = true; if (role === "Master") user.roleMap.Admin = true; });
          user.elevatedRole = ["Reviewer", "Approver", "Admin"].filter(function (role) { return user.roleMap[role]; })[0] || "";
          user.roleList = roles.join(", ") || "Requestor";
          return user;
        });
      }
      function previewRoleUsers() {
        return normalizeRoleUsers([]);
      }
      function dateInputValue(value) {
        var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
        return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
      }
      function dateApiValue(value) {
        if (!value) return null;
        var date = value instanceof Date ? value : dateInputValue(value);
        if (!date || isNaN(date.getTime())) return null;
        return date.getFullYear() + "-" + ("0" + (date.getMonth() + 1)).slice(-2) + "-" + ("0" + date.getDate()).slice(-2);
      }
      vm.openProfile = function () {
        vm.delegation = null;
        vm.delegationCandidates = [];
        vm.receivedDelegations = vm.delegators || [];
        vm.form = { delegateUserId: null, startDate: dateInputValue(dateApiValue(new Date())), endDate: null };
        vm.modal = { type: "profile", kicker: "ACCOUNT SETTINGS", title: "My profile", submit: "Save delegation" };
        loadDelegation();
        redraw();
      };
      function loadDelegation() {
        if (vm.demo) return $q.when();
        // Loaded separately so the user list still appears if the current-delegation lookup fails.
        var candidates = $http.get("api/delegation/candidates").then(function (response) {
          vm.delegationCandidates = (response.data || []).concat(vm.delegationCandidates.filter(function (u) { return u.isCurrentDelegate; }));
        }, function (response) { noticeError(responseMessage(response, "Unable to load the user list.")); });
        var current = $http.get("api/delegation").then(function (response) {
          var data = response.data || {};
          vm.delegation = data.delegation || null;
          vm.receivedDelegations = data.received || [];
        }, function (response) { noticeError(responseMessage(response, "Unable to load your delegation.")); });
        return $q.all([candidates, current]).then(function () {
          if (vm.delegation && vm.modal && vm.modal.type === "profile") {
            vm.form.delegateUserId = vm.delegation.delegateUserId;
            vm.form.startDate = dateInputValue(vm.delegation.startDate);
            vm.form.endDate = dateInputValue(vm.delegation.endDate);
            if (!vm.delegationCandidates.some(function (u) { return Number(u.userId) === Number(vm.delegation.delegateUserId); }))
              vm.delegationCandidates.push({ userId: vm.delegation.delegateUserId, displayName: vm.delegation.delegateName, email: vm.delegation.delegateEmail, isCurrentDelegate: true });
          }
          if (vm.modal && vm.modal.type === "profile") vm.modal.submit = vm.delegation ? "Update delegation" : "Save delegation";
          redraw();
          $timeout(function () { window.jQuery("select[falcon-select2]").trigger("change.select2"); }, 0, false);
        });
      }
      function saveDelegation() {
        if (!vm.form.delegateUserId) { noticeError("Select a delegate."); return; }
        if (vm.session && vm.delegationCandidates.some(function (u) { return Number(u.userId) === Number(vm.form.delegateUserId) && sameEmail(u.email, vm.session.email); })) { noticeError("You cannot delegate to yourself."); return; }
        var payload = { delegateUserId: Number(vm.form.delegateUserId), startDate: dateApiValue(vm.form.startDate), endDate: dateApiValue(vm.form.endDate) };
        if (payload.endDate && payload.startDate && payload.endDate < payload.startDate) { noticeError("End date cannot be before the start date."); return; }
        if (vm.demo) { noticeError("Connect to the server to manage delegation."); return; }
        var isUpdate = !!vm.delegation;
        $http.post("api/delegation", payload).then(function () {
          notice(isUpdate ? "Delegation updated" : "Delegation saved");
          vm.close();
        }, function (response) { noticeError(responseMessage(response, "Unable to save the delegation.")); });
      }
      vm.revokeDelegation = function () {
        if (!vm.delegation || !window.confirm("Revoke delegation to " + (vm.delegation.delegateName || vm.delegation.delegateEmail) + "? Their access to your review/approval items ends immediately.")) return;
        $http.post("api/delegation/revoke").then(function () {
          notice("Delegation revoked");
          vm.delegation = null;
          vm.form.delegateUserId = null;
          vm.form.endDate = null;
          vm.modal.submit = "Save delegation";
          redraw();
        }, function (response) { noticeError(responseMessage(response, "Unable to revoke the delegation.")); });
      };
      vm.saveUserRoles = function (user) {
        var selected = user.elevatedRole ? [user.elevatedRole] : [];
        if (vm.demo) { user.roleList = selected.length ? "Requestor, " + selected.join(", ") : "Requestor"; vm.updateRoleView(true); notice("Roles updated"); return; }
        $http.post("api/portfolio/roles", { userId: user.userId, roles: selected }).then(function () {
          user.roleList = selected.length ? "Requestor, " + selected.join(", ") : "Requestor";
          vm.updateRoleView(true);
          notice("Roles updated");
        }, function (response) { noticeError(responseMessage(response, "Unable to update roles.")); });
      };
      vm.openUser = function (user) {
        var roles = user ? (user.roleNames || []) : [];
        vm.form = angular.copy(user || { isActive: true, portalAccess: true });
        vm.form.role = roles.indexOf("Master") >= 0 ? "Master" : (user && user.elevatedRole || "");
        vm.form.password = "";
        vm.form.securityQuestionId = null;
        vm.form.securityAnswer = "";
        vm.form.resetSecurityQuestion = false;
        vm.modal = { type: "user", kicker: "ADMINISTRATION", title: user ? "Edit user" : "Add user", submit: user ? "Save changes" : "Create user" };
        redraw();
      };
      vm.changeCredentialReset = function () {
        if (vm.form && vm.form.resetSecurityQuestion) {
          vm.form.securityQuestionId = null;
          vm.form.securityAnswer = "";
        }
      };
      vm.saveManagedUser = function () {
        var form = vm.form || {};
        var payload = {
          userId: form.userId || null,
          email: String(form.email || "").trim(),
          displayName: String(form.displayName || "").trim(),
          roles: form.role ? [form.role] : [],
          isActive: !!form.isActive,
          portalAccess: !!form.portalAccess,
          password: form.password || "",
          securityQuestionId: form.securityQuestionId || null,
          securityAnswer: form.securityAnswer || "",
          resetSecurityQuestion: !!form.resetSecurityQuestion,
        };
        if (payload.resetSecurityQuestion && !window.confirm("Require this user to sign in with the temporary password and choose a new password and recovery question?")) return;
        if (payload.userId && payload.password && !window.confirm("Set a new password for " + payload.displayName + "?")) return;
        if (vm.demo) {
          var demoUser = (vm.roleUsers || []).filter(function (item) { return Number(item.userId) === Number(payload.userId); })[0];
          if (!demoUser) { payload.userId = Date.now(); demoUser = {}; vm.roleUsers.push(demoUser); }
          angular.extend(demoUser, payload, { roles: payload.roles.join(","), userId: payload.userId });
          normalizeRoleUsers([demoUser]);
          vm.roleUsers = normalizeRoleUsers(vm.roleUsers);
          vm.updateRoleView(true);
          vm.close();
          notice(payload.userId === form.userId ? "User updated" : "User created");
          return;
        }
        $http.post("api/portfolio/users", payload).then(function () {
          vm.close();
          notice(payload.userId ? "User updated" : "User created");
          loadRoles(true);
        }, function (response) { noticeError(responseMessage(response, "Unable to save user.")); });
      };
      function saveManagedUserState(user, nextActive, nextPortalAccess) {
        var payload = {
          userId: user.userId,
          email: user.email,
          displayName: user.displayName,
          roles: user.roleNames && user.roleNames.indexOf("Master") >= 0 ? ["Master"] : (user.elevatedRole ? [user.elevatedRole] : []),
          isActive: nextActive,
          portalAccess: nextPortalAccess,
          password: "",
          resetSecurityQuestion: false,
        };
        if (vm.demo) {
          user.isActive = nextActive;
          user.portalAccess = nextPortalAccess;
          vm.updateRoleView(true);
          notice("User access updated");
          return;
        }
        $http.post("api/portfolio/users", payload).then(function () {
          notice("User access updated");
          loadRoles(true);
        }, function (response) { noticeError(responseMessage(response, "Unable to update user access.")); });
      }
      vm.toggleUserActive = function (user) {
        if (!user) return;
        var next = !user.isActive;
        if (!next && !window.confirm("Disable " + user.displayName + "? Their active sessions will be revoked.")) return;
        saveManagedUserState(user, next, user.portalAccess);
      };
      vm.togglePortalAccess = function (user) {
        if (!user) return;
        var next = !user.portalAccess;
        if (!next && !window.confirm("Disable portal access for " + user.displayName + "? Their active sessions will be revoked.")) return;
        saveManagedUserState(user, user.isActive, next);
      };
      vm.deleteManagedUser = function (user) {
        if (!user || !window.confirm("Permanently delete " + user.displayName + " (" + user.email + ")? Linked business records prevent deletion. This cannot be undone.")) return;
        if (vm.demo) {
          vm.roleUsers = vm.roleUsers.filter(function (item) { return Number(item.userId) !== Number(user.userId); });
          vm.updateRoleView(true);
          notice("User deleted");
          return;
        }
        $http.delete("api/portfolio/users/" + user.userId).then(function () {
          notice("User deleted");
          loadRoles(true);
        }, function (response) { noticeError(responseMessage(response, "Unable to delete user.")); });
      };
      vm.refreshTransactions = function (silent) {
        if (vm.refreshing) return;
        vm.refreshing = true;
        var loadedProjectIds = (vm.projects || []).filter(function (project) { return project.expanded || project.petsLoaded; }).map(function (project) { return project.projectId; });
        if (vm.demo) {
          prepareProjects();
          vm.updateView(true);
          vm.refreshing = false;
          if (!silent) notice("Transactions refreshed");
          redraw();
          return;
        }
        loadDashboard().then(function () {
          return $q.all(loadedProjectIds.map(function (projectId) { return refreshProjectPets(projectId, true, true); }));
        }).then(function () {
          return $q.all([loadRoles(vm.tab === "roles"), loadCurrencies(vm.tab === "currencies"), loadVendors(vm.tab === "vendors"), loadPlatforms(vm.tab === "platforms"), loadGlFunds(vm.tab === "gl")]);
        }).then(function () {
          if (!silent) notice("Transactions refreshed");
          vm.refreshing = false;
          redraw();
        }, function () {
          vm.refreshing = false;
          redraw();
        });
      };

      // Session management: 25-minute idle logout, keep-alive while the user is active,
      // and an automatic refresh after a child page (modal) submit.
      var idleTimeoutMs = 25 * 60 * 1000;
      var keepAliveMs = 5 * 60 * 1000;
      var lastActivity = Date.now();
      var lastServerTouch = Date.now();
      var keepAliveInFlight = false;
      var pendingRefresh = false;
      var autoRefreshTimer = null;
      function sessionActive() {
        return !!(vm.session && !vm.demo && sessionStorage.getItem("dfmToken"));
      }
      function expireSession(message) {
        if (!vm.session) return;
        pendingRefresh = false;
        if (autoRefreshTimer) { $timeout.cancel(autoRefreshTimer); autoRefreshTimer = null; }
        if (vm.modal) vm.close();
        vm.signOut();
        noticeError(message);
      }
      function checkIdle() {
        if (sessionActive() && Date.now() - lastActivity >= idleTimeoutMs) {
          expireSession("You were signed out after 25 minutes of inactivity. Please sign in again.");
          return true;
        }
        return false;
      }
      function recordActivity() {
        // Check before recording so the first click after a long idle period (or sleep) cannot submit stale data.
        if (checkIdle()) { $scope.$applyAsync(); return; }
        lastActivity = Date.now();
        if (sessionActive() && !keepAliveInFlight && lastActivity - lastServerTouch >= keepAliveMs) {
          keepAliveInFlight = true;
          $http.get("api/auth/session", { params: { _: Date.now() } }).finally(function () { keepAliveInFlight = false; });
        }
      }
      function scheduleAutoRefresh() {
        if (autoRefreshTimer) $timeout.cancel(autoRefreshTimer);
        autoRefreshTimer = $timeout(function () {
          autoRefreshTimer = null;
          if (!pendingRefresh || vm.modal || !sessionActive()) return;
          // Wait for chained saves (attachments, follow-up loads) to finish before refreshing.
          if ($http.pendingRequests.length || vm.refreshing) { scheduleAutoRefresh(); return; }
          pendingRefresh = false;
          vm.refreshTransactions(true);
        }, 600);
      }
      ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "scroll"].forEach(function (eventName) {
        document.addEventListener(eventName, recordActivity, { capture: true, passive: true });
      });
      document.addEventListener("visibilitychange", function () { if (!document.hidden && checkIdle()) $scope.$applyAsync(); });
      $interval(checkIdle, 30 * 1000);
      $scope.$on("dfm:serverTouched", function () { lastServerTouch = Date.now(); });
      $scope.$on("dfm:sessionExpired", function () { expireSession("Your session has expired. Please sign in again."); });
      $scope.$on("dfm:dataChanged", function () {
        pendingRefresh = true;
        if (!vm.modal) scheduleAutoRefresh();
      });

      initializeBrowserNavigation();
      if (!restoreSession()) {
        prepareProjects();
        vm.updateView();
        redraw();
      }
    });
})();
