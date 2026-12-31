import {
  LayoutGrid, Users, FlaskConical, FileText, Box, Boxes, Wrench, Truck, CreditCard,
  UserCheck, BarChart3, Layers, ShieldAlert, ClipboardList, PackageCheck,
  UserPlus, Clock, Bell, ClipboardCheck, AlertTriangle, RefreshCw, Package, Shield, ShieldCheck,
  Receipt, TrendingUp, Target, DollarSign, Percent, Calendar, Cpu, Activity,
  CheckCircle, XCircle, Database, ArrowRightLeft, ArrowLeftRight, ArrowDownUp, ShoppingCart,
  ListTodo, FileSignature, Car, UserCircle, Map, MapPin, History, Navigation, ArrowDownLeft,
  ArrowUpRight, BookOpen, Wallet, Building, Book, Notebook, Library, Scale, Landmark,
  Calculator, ShoppingBag, CalendarOff, Award, Files, MessageSquare, BellRing, Hash, Ruler, Grid,
  RotateCcw, Monitor, Server, ActivitySquare, Terminal, Eye, Navigation2,
  BadgeCheck, FileCheck, FileSpreadsheet, Download
} from 'lucide-react';

export const navigationConfig = {
  'Sales': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/sales/dashboard' },
    { id: 'daily-task', label: 'Daily Tasks', icon: ClipboardList, path: '/sales/daily-task' },
    { id: 'leads', label: 'Leads Directory', icon: Users, path: '/sales/leads', group: 'CRM' },
    { id: 'samples', label: 'Sample Management', icon: FlaskConical, path: '/sales/samples', group: 'CRM' },
    { id: 'quotations', label: 'Quotations', icon: FileText, path: '/sales/quotations', group: 'Sales' },
    { id: 'orders', label: 'Orders', icon: Box, path: '/sales/orders', group: 'Sales' },
    { id: 'production-status', label: 'Production Status', icon: Wrench, path: '/sales/production-status', group: 'Sales' },
    { id: 'payment-followup', label: 'Payment Follow-up', icon: CreditCard, path: '/sales/payment-followup', group: 'Sales' },
    { id: 'payment-history', label: 'Payment History', icon: History, path: '/sales/payment-history', group: 'Sales' },
    { id: 'customers', label: 'Customers', icon: UserCheck, path: '/sales/customers', group: 'Sales' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/sales/customer-complaints', group: 'Sales' },
    { id: 'reports', label: 'Reports', icon: BarChart3, path: '/sales/reports' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/sales/profile' }
  ],

  'SuperSales': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/supersales/dashboard' },
    { id: 'daily-task', label: 'Daily Tasks', icon: ClipboardList, path: '/supersales/daily-task' },
    { id: 'leads', label: 'Leads Directory', icon: Users, path: '/supersales/leads', group: 'CRM' },
    { id: 'samples', label: 'Sample Management', icon: FlaskConical, path: '/supersales/samples', group: 'CRM' },
    { id: 'quotations', label: 'Quotations', icon: FileText, path: '/supersales/quotations', group: 'SuperSales' },
    { id: 'orders', label: 'Orders', icon: Box, path: '/supersales/orders', group: 'SuperSales' },
    { id: 'production-status', label: 'Production Status', icon: Wrench, path: '/supersales/production-status', group: 'SuperSales' },
    { id: 'payment-followup', label: 'Payment Follow-up', icon: CreditCard, path: '/supersales/payment-followup', group: 'SuperSales' },
    { id: 'payment-history', label: 'Payment History', icon: History, path: '/supersales/payment-history', group: 'SuperSales' },
    { id: 'customers', label: 'Customers', icon: UserCheck, path: '/supersales/customers', group: 'SuperSales' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/supersales/customer-complaints', group: 'SuperSales' }
  ],

  'Production': [
    { type: 'badge', label: 'PRODUCTION' },
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/production/dashboard' },
    { id: 'incoming-orders', label: 'Incoming Orders', icon: Box, path: '/production/incoming-orders' },

    { id: 'work-orders', label: 'Work Orders', icon: ClipboardList, path: '/production/work-orders' },

    { id: 'floor', label: 'Production Floor', icon: Wrench, path: '/production/floor' },
    { id: 'daily-report', label: 'Daily Production Report', icon: FileText, path: '/production/daily-report' },
    { id: 'completed', label: 'Completed', icon: ClipboardCheck, path: '/production/completed' },
    { id: 'all-stock', label: 'All Stock', icon: Boxes, path: '/production/all-stock' },

    {
      id: 'material-workflow',
      label: 'Material Requests',
      icon: Layers,
      path: '/production/material-requests',
      subItems: [
        { id: 'material-requests', label: 'Material Requests', path: '/production/material-requests' },
        { id: 'material-request-history', label: 'Material Request History', path: '/production/material-requests?tab=history' }
      ]
    },
    { id: 'store-releases', label: 'Store Releases', icon: PackageCheck, path: '/production/store-releases' },
    { id: 'qc-failed', label: 'QC Failed & Reproduction', icon: RefreshCw, path: '/production/qc-failed' },
    { id: 'testing', label: 'Testing', icon: ClipboardCheck, path: '/production/testing' },

    { id: 'machines', label: 'Machine Performance', icon: Cpu, path: '/production/machines' },
    { id: 'reports', label: 'Reports', icon: BarChart3, path: '/production/reports' },


    { type: 'badge', label: 'QUALITY & DISPATCH' },
    { id: 'qc-pending', label: 'Pending Inspections', icon: Clock, path: '/production/qc-pending' },
    { id: 'ready-for-dispatch', label: 'Ready for Dispatch', icon: Truck, path: '/production/ready-for-dispatch' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/production/profile' }
  ],

  'Plant Head': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/plant-head/dashboard' },
    { id: 'daily-summary', label: 'Daily Summary', icon: LayoutGrid, path: '/plant-head/daily-summary' },

    { id: 'incoming-orders', label: 'Incoming Orders', icon: Box, path: '/plant-head/incoming-orders', group: 'Planning Board' },
    { id: 'planning', label: 'Planning', icon: Wrench, path: '/plant-head/planning', group: 'Planning Board' },
    { id: 'production-target', label: 'Production Target', icon: Target, path: '/plant-head/production-target', group: 'Target Management' },
    { id: 'dispatch-target', label: 'Dispatch Target', icon: Truck, path: '/plant-head/dispatch-target', group: 'Target Management' },


    { id: 'products', label: 'Products', icon: Package, path: '/plant-head/products', group: 'Catalog Management' },
    { id: 'categories', label: 'Categories', icon: Grid, path: '/plant-head/categories', group: 'Catalog Management' },
    { id: 'all-stock', label: 'All Stock', icon: Boxes, path: '/plant-head/all-stock', group: 'Catalog Management' },
    { id: 'material-approvals', label: 'Material Approvals', icon: FileCheck, path: '/plant-head/material-approvals' },
    { id: 'indent-approvals', label: 'Indent Approvals', icon: CheckCircle, path: '/plant-head/indent-approvals' },
    { id: 'purchase-approvals', label: 'Purchase Approvals', icon: FileCheck, path: '/plant-head/purchase-approvals' },
    { id: 'replacements', label: 'Replacement Requests', icon: RefreshCw, path: '/plant-head/replacements' },
    { id: 'returns', label: 'Return Requests', icon: RefreshCw, path: '/plant-head/returns' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/plant-head/customer-complaints', group: 'Planning Board' },
    {
      id: 'analytics-and-reports',
      label: 'Analytics & Reports',
      icon: BarChart3,
      path: '/plant-head/production-analytics',
      subItems: [
        { id: 'production-analytics', label: 'Production Analytics', path: '/plant-head/production-analytics' },
        { id: 'dispatch-analytics', label: 'Dispatch Analytics', path: '/plant-head/dispatch-analytics' },
        { id: 'material-analytics', label: 'Store Analytics', path: '/plant-head/material-analytics' }
      ]
    },
    { id: 'raw-inventory', label: 'Raw Inventory', icon: Layers, path: '/plant-head/raw-inventory' },
    { id: 'qc-failures', label: 'QC Failures', icon: ShieldAlert, path: '/plant-head/qc-failures' },
    { id: 'testing', label: 'Production Testing', icon: ClipboardCheck, path: '/plant-head/testing' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/plant-head/profile' },
    { id: 'recruitment-request', label: 'Recruitment Request', icon: UserPlus, path: '/plant-head/recruitment-request', group: 'Planning Board' },

    { id: 'daily-reports', label: 'Daily Reports', icon: FileText, path: '/plant-head/daily-reports' },
    { id: 'leave-approvals', label: 'Leave Approvals', icon: Calendar, path: '/plant-head/leave-approvals' },
    { id: 'attendance', label: 'Attendance Data', icon: Clock, path: '/plant-head/attendance' },
    { id: 'sops', label: "SOP's & HR Forms", icon: BookOpen, path: '/plant-head/sops' }
  ],

  'Store': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/store/dashboard' },
    { id: 'raw-inventory', label: 'Raw Inventory', icon: Layers, path: '/store/raw-inventory' },
    { id: 'low-stock-alerts', label: 'Low Stock Alerts', icon: AlertTriangle, path: '/store/low-stock-alerts' },
    { id: 'analysis-requests', label: 'Product & Brand Analysis', icon: ClipboardList, path: '/store/analysis-requests', group: 'Inward Quality & Returns' },
    { id: 'material-requests', label: 'Material Requests', icon: ClipboardList, path: '/store/material-requests' },
    { id: 'store-releases', label: 'Store Releases', icon: PackageCheck, path: '/store/store-releases' },
    { id: 'issued-history', label: 'Material Issued History', icon: History, path: '/store/issued-history' },
    {
      id: 'purchase',
      label: 'Purchase',
      icon: FileText,
      path: '/store/purchase',
      subItems: [
        { id: 'verify-delivery', label: 'Verify Delivery', path: '/store/purchase?tab=Verify Delivery' },
        { id: 'delivery-history', label: 'Delivery History', path: '/store/purchase?tab=Delivery History' },
        { id: 'grn-history', label: 'GRN History', path: '/store/purchase?tab=GRN History' },
        { id: 'material-rejections', label: 'Material Rejections', path: '/store/purchase?tab=Material Rejections' },
        { id: 'replacement-deliveries', label: 'Replacement Deliveries', path: '/store/purchase?tab=Replacement Deliveries' },
        { id: 'indent-history', label: 'Indent History', path: '/store/purchase?tab=Indent History' }
      ]
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      path: '/store/reports',
      subItems: [
        { id: 'summary-report', label: 'Store Summary Report', path: '/store/reports' }
      ]
    },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/store/profile' }
  ],

  'Dispatch': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/dispatch/dashboard' },
    { id: 'finished-goods', label: 'Finished Goods', icon: PackageCheck, path: '/dispatch/finished-goods', group: 'Logistics' },
    {
      id: 'Sales-order dispatch',
      label: 'Sales Order Dispatch',
      icon: Truck,
      path: '/dispatch/orders',
      group: 'Logistics',
      subItems: [
        { id: 'pending-dispatch', label: 'Pending Dispatch Queue', path: '/dispatch/orders' },
        { id: 'in-transit', label: 'In Transit Queue', path: '/dispatch/in-transit' },
        { id: 'delivered', label: 'Out for Delivery / POD', path: '/dispatch/delivery' },
        { id: 'dispatch-history', label: 'Dispatch History', path: '/dispatch/history' },
      ],
    },
    {
      id: 'sample-dispatch', label: 'Sample Dispatch', icon: FlaskConical, path: '/dispatch/sample-dispatch', group: 'Logistics',
      subItems: [
        { id: 'sample-pending', label: 'Pending Dispatch', path: '/dispatch/sample-dispatch?status=pending' },
        { id: 'sample-create', label: 'Create Sample Dispatch', path: '/dispatch/sample-dispatch/create/new' },
        { id: 'sample-transit', label: 'In Transit', path: '/dispatch/sample-dispatch?status=in-transit' },
        { id: 'sample-delivered', label: 'Delivered', path: '/dispatch/sample-dispatch?status=delivered' },
        { id: 'sample-all', label: 'All', path: '/dispatch/sample-dispatch?status=all' },
      ],
    },
    {
      id: 'replacements', label: 'Replacement Dispatch', icon: RefreshCw, path: '/dispatch/replacements', group: 'Logistics',
      subItems: [
        { id: 'replacement-pending', label: 'Pending Dispatch', path: '/dispatch/replacements?status=pending' },
        { id: 'replacement-transit', label: 'In Transit', path: '/dispatch/replacements?status=in-transit' },
        { id: 'replacement-delivered', label: 'Delivered', path: '/dispatch/replacements?status=delivered' },
      ],
    },
    {
      id: 'returns',
      label: 'Return Dispatch',
      icon: RotateCcw,
      path: '/dispatch/returns',
      group: 'Logistics',
      subItems: [
        { id: 'return-pending', label: 'Pending Dispatch', path: '/dispatch/returns?status=pending' },
        { id: 'return-transit', label: 'In Transit', path: '/dispatch/returns?status=in-transit' },
        { id: 'return-delivered', label: 'Delivered', path: '/dispatch/returns?status=delivered' },
      ],
    },
    { id: 'daily-report', label: 'Daily Dispatch Report', icon: FileText, path: '/dispatch/daily-report', group: 'Logistics' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/dispatch/customer-complaints', group: 'Logistics' },
    { id: 'remaining', label: 'Remaining Dispatch', icon: ClipboardList, path: '/dispatch/remaining' },
    { id: 'history', label: 'Dispatch History', icon: History, path: '/dispatch/history', group: 'Logistics' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/dispatch/profile' }
  ],

  'Dispatch 2': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/dispatch-2/dashboard' },
    { id: 'finished-goods', label: 'Finished Goods', icon: PackageCheck, path: '/dispatch-2/finished-goods', group: 'Logistics' },
    {
      id: 'Sales-order dispatch',
      label: 'Sales Order Dispatch',
      icon: Truck,
      path: '/dispatch-2/orders',
      group: 'Logistics',
      subItems: [
        { id: 'pending-dispatch', label: 'Pending Dispatch Queue', path: '/dispatch-2/orders' },
        { id: 'in-transit', label: 'In Transit Queue', path: '/dispatch-2/in-transit' },
        { id: 'delivered', label: 'Out for Delivery / POD', path: '/dispatch-2/delivery' },
        { id: 'dispatch-history', label: 'Dispatch History', path: '/dispatch-2/history' },
      ],
    },
    {
      id: 'sample-dispatch', label: 'Sample Dispatch', icon: FlaskConical, path: '/dispatch-2/sample-dispatch', group: 'Logistics',
      subItems: [
        { id: 'sample-pending', label: 'Pending Dispatch', path: '/dispatch-2/sample-dispatch?status=pending' },
        { id: 'sample-create', label: 'Create Sample Dispatch', path: '/dispatch-2/sample-dispatch/create/new' },
        { id: 'sample-transit', label: 'In Transit', path: '/dispatch-2/sample-dispatch?status=in-transit' },
        { id: 'sample-delivered', label: 'Delivered', path: '/dispatch-2/sample-dispatch?status=delivered' },
        { id: 'sample-all', label: 'All', path: '/dispatch-2/sample-dispatch?status=all' },
      ],
    },
    {
      id: 'replacements', label: 'Replacement Dispatch', icon: RefreshCw, path: '/dispatch-2/replacements', group: 'Logistics',
      subItems: [
        { id: 'replacement-pending', label: 'Pending Dispatch', path: '/dispatch-2/replacements?status=pending' },
        { id: 'replacement-transit', label: 'In Transit', path: '/dispatch-2/replacements?status=in-transit' },
        { id: 'replacement-delivered', label: 'Delivered', path: '/dispatch-2/replacements?status=delivered' },
      ],
    },
    {
      id: 'returns',
      label: 'Return Dispatch',
      icon: RotateCcw,
      path: '/dispatch-2/returns',
      group: 'Logistics',
      subItems: [
        { id: 'return-pending', label: 'Pending Dispatch', path: '/dispatch-2/returns?status=pending' },
        { id: 'return-transit', label: 'In Transit', path: '/dispatch-2/returns?status=in-transit' },
        { id: 'return-delivered', label: 'Delivered', path: '/dispatch-2/returns?status=delivered' },
      ],
    },
    { id: 'daily-report', label: 'Daily Dispatch Report', icon: FileText, path: '/dispatch-2/daily-report', group: 'Logistics' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/dispatch-2/customer-complaints', group: 'Logistics' },
    { id: 'remaining', label: 'Remaining Dispatch', icon: ClipboardList, path: '/dispatch-2/remaining' },
    { id: 'history', label: 'Dispatch History', icon: History, path: '/dispatch-2/history', group: 'Logistics' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/dispatch-2/profile' }
  ],

  'Finance Executive': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/finance-executive/dashboard' },
    { id: 'daily-tasks', label: 'Tasks', icon: ClipboardList, path: '/finance-executive/daily-tasks' },
    {
      id: 'payment-verification',
      label: 'Payment Verification',
      icon: BadgeCheck,
      path: '/finance-executive/payment-verification',
      subItems: [
        { id: 'payment-verification', label: 'Payment Verification Queue', path: '/finance-executive/payment-verification' },
        { id: 'payment-receipts', label: 'Payment Receipts', path: '/finance-executive/receipts' },
        { id: 'outstanding-payments', label: 'Outstanding Payments', path: '/finance-executive/outstanding' },
        { id: 'customers', label: 'Customers', path: '/finance-executive/customers' },
      ],
    },
    { id: 'ready-for-dispatch', label: 'Ready for Dispatch', icon: Truck, path: '/finance/ready-for-dispatch' },
    { id: 'invoices', label: 'Invoice Queue', icon: Receipt, path: '/finance/invoices' },
    { id: 'reports', label: 'Reports', icon: BarChart3, path: '/finance-executive/reports' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/finance-executive/profile' }
  ],

  'Finance': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/finance/dashboard' },
    { id: 'monthly-sales-collection', label: 'Monthly Sales & Collection', icon: TrendingUp, path: '/finance/monthly-sales-collection' },
    { id: 'ready-for-dispatch', label: 'Ready for Dispatch', icon: Truck, path: '/finance/ready-for-dispatch' },
    { id: 'invoices', label: 'Invoice Queue', icon: Receipt, path: '/finance/invoices' },
    { id: 'daily-tasks', label: 'Daily Tasks', icon: ClipboardList, path: '/finance/daily-tasks' },
    {
      id: 'payment-verification',
      label: 'Payment Verification',
      icon: BadgeCheck,
      path: '/finance/payment-verification',
      subItems: [
        { id: 'payment-verification', label: 'Payment Verification Queue', path: '/finance/payment-verification' },
        { id: 'payment-receipts', label: 'Payment Receipts', path: '/finance/receipts' },
        { id: 'outstanding-payments', label: 'Outstanding Payments', path: '/finance/outstanding' },
        { id: 'customers', label: 'Customers', path: '/finance/customers' }
      ]
    },
    {
      id: 'po-requests',
      label: 'PO Requests',
      icon: FileText,
      path: '/finance/po-requests',
      subItems: [
        { id: 'pending-requests', label: 'Pending Requests', path: '/finance/po-requests?tab=Pending Requests' },
        { id: 'create-po', label: 'Create PO', path: '/finance/po-requests?tab=Create PO' },
        { id: 'draft-pos', label: 'Draft POs', path: '/finance/po-requests?tab=Draft POs' },
        { id: 'pending-approval', label: 'Pending Approval', path: '/finance/po-requests?tab=Pending Approval' },
        { id: 'approved-pos', label: 'Approved POs', path: '/finance/po-requests?tab=Approved POs' },
        { id: 'delivery-audit', label: 'Delivery Audit', path: '/finance/po-requests?tab=Delivery Audit' },
        { id: 'partial-delivery', label: 'Partial Delivery', path: '/finance/po-requests?tab=Partial Delivery' },
        { id: 'closed-pos', label: 'Closed POs', path: '/finance/po-requests?tab=Closed POs' },
        { id: 'history', label: 'History', path: '/finance/po-requests?tab=History' }
      ]
    },
    { id: 'rejection-management', label: 'Material Rejections', icon: AlertTriangle, path: '/finance/rejection-management' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/finance/customer-complaints' },

    {
      id: 'salary',
      label: 'Salary & Payroll',
      icon: CreditCard,
      path: '/finance/salary/pending',
      subItems: [
        { id: 'pending-salary', label: 'Pending Salary Payments', path: '/finance/salary/pending' },
        { id: 'processing-salary', label: 'Processing', path: '/finance/salary/processing' },
        { id: 'paid-salary', label: 'Paid Salaries', path: '/finance/salary/paid' },
        { id: 'salary-history', label: 'Salary History', path: '/finance/salary/history' }
      ]
    },

    { id: 'reports', label: 'Reports', icon: BarChart3, path: '/finance/reports' },
    { id: 'finance-expenses', label: 'Finance Expense', icon: Receipt, path: '/finance/expenses' },
    { id: 'expense-management', label: 'Expense Management', icon: CreditCard, path: '/finance/expense-management' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/finance/profile' }
  ],

  'HR': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/hr/dashboard' },
    { id: 'employees', label: 'Staff Directory', icon: UserCheck, path: '/hr/employees' },
    { id: 'register-staff', label: 'Register Staff', icon: UserPlus, path: '/hr/register-staff' },
    { id: 'users', label: 'User Management', icon: Users, path: '/hr/users' },
    { id: 'recruitment', label: 'Recruitment Requisitions', icon: UserPlus, path: '/hr/recruitment' },
    { id: 'attendance', label: 'Attendance & Clock', icon: Clock, path: '/hr/attendance' },
    { id: 'map', label: 'Live User Map', icon: MapPin, path: '/hr/map' },
    { id: 'leaves', label: 'Leave Workflows', icon: FileText, path: '/hr/leaves' },
    { id: 'exit-clearance', label: 'Exit Clearance', icon: PackageCheck, path: '/hr/exit-clearance' },
    { id: 'sops', label: "SOP's & HR Forms", icon: BookOpen, path: '/hr/sops' },
    {
      id: 'salary',
      label: 'Salary Management',
      icon: CreditCard,
      path: '/hr/salary/prepare',
      subItems: [
        { id: 'prepare-salary', label: 'Prepare Salary', path: '/hr/salary/prepare' },
        { id: 'salary-status', label: 'Salary Approval Status', path: '/hr/salary/status' },
        { id: 'salary-history', label: 'Salary History', path: '/hr/salary/history' }
      ]
    },
    { id: 'notifications', label: 'HR Notifications', icon: Bell, path: '/hr/notifications' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/hr/profile' },
    { id: 'expense-management', label: 'Expense Management', icon: CreditCard, path: '/hr/expense-management' },
    { id: 'leave-approvals', label: 'Leave Approvals', icon: Calendar, path: '/hr/leave-approvals' },
    { id: 'attendance-requests', label: 'Attendance Requests', icon: Clock, path: '/hr/attendance-requests' },
    { id: 'complain-center', label: 'Complaint Center', icon: ShieldAlert, path: '/hr/complain-center' }
  ],
  'Back Office': [
    { id: 'dispatch', label: 'Dispatch', icon: Truck, path: '/back-office' },
    { id: 'sample-tracker', label: 'Sample Tracker', icon: Package, path: '/back-office/sample-tracker' },
    { id: 'outward-register', label: 'Outward Register', icon: Boxes, path: '/back-office/outward-register' },
    { id: 'payment-follow-ups', label: 'Payment Follow Ups', icon: Receipt, path: '/back-office/payment-follow-ups' },
    { id: 'outstanding', label: 'Outstanding', icon: DollarSign, path: '/back-office/outstanding' },
    { id: 'hcppl-sheet', label: 'HCPPL Sheet', icon: FileSpreadsheet, path: '/back-office/hcppl-ar' },
    { id: 'appl-sheet', label: 'APPL Sheet', icon: FileSpreadsheet, path: '/back-office/appl-ar' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/profile' },
  ],
  'BACK_OFFICE': [
    { id: 'dispatch', label: 'Dispatch', icon: Truck, path: '/back-office' },
    { id: 'sample-tracker', label: 'Sample Tracker', icon: Package, path: '/back-office/sample-tracker' },
    { id: 'outward-register', label: 'Outward Register', icon: Boxes, path: '/back-office/outward-register' },
    { id: 'payment-follow-ups', label: 'Payment Follow Ups', icon: Receipt, path: '/back-office/payment-follow-ups' },
    { id: 'outstanding', label: 'Outstanding', icon: DollarSign, path: '/back-office/outstanding' },
    { id: 'hcppl-sheet', label: 'HCPPL Sheet', icon: FileSpreadsheet, path: '/back-office/hcppl-ar' },
    { id: 'appl-sheet', label: 'APPL Sheet', icon: FileSpreadsheet, path: '/back-office/appl-ar' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/profile' },
  ],
  'back-office': [
    { id: 'dispatch', label: 'Dispatch', icon: Truck, path: '/back-office' },
    { id: 'sample-tracker', label: 'Sample Tracker', icon: Package, path: '/back-office/sample-tracker' },
    { id: 'outward-register', label: 'Outward Register', icon: Boxes, path: '/back-office/outward-register' },
    { id: 'payment-follow-ups', label: 'Payment Follow Ups', icon: Receipt, path: '/back-office/payment-follow-ups' },
    { id: 'outstanding', label: 'Outstanding', icon: DollarSign, path: '/back-office/outstanding' },
    { id: 'hcppl-sheet', label: 'HCPPL Sheet', icon: FileSpreadsheet, path: '/back-office/hcppl-ar' },
    { id: 'appl-sheet', label: 'APPL Sheet', icon: FileSpreadsheet, path: '/back-office/appl-ar' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/profile' },
  ],
  'Back Office / Admin': [
    { id: 'dispatch', label: 'Dispatch', icon: Truck, path: '/back-office' },
    { id: 'sample-tracker', label: 'Sample Tracker', icon: Package, path: '/back-office/sample-tracker' },
    { id: 'outward-register', label: 'Outward Register', icon: Boxes, path: '/back-office/outward-register' },
    { id: 'payment-follow-ups', label: 'Payment Follow Ups', icon: Receipt, path: '/back-office/payment-follow-ups' },
    { id: 'outstanding', label: 'Outstanding', icon: DollarSign, path: '/back-office/outstanding' },
    { id: 'hcppl-sheet', label: 'HCPPL Sheet', icon: FileSpreadsheet, path: '/back-office/hcppl-ar' },
    { id: 'appl-sheet', label: 'APPL Sheet', icon: FileSpreadsheet, path: '/back-office/appl-ar' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/profile' },
  ],

  'Admin': [
    { id: 'dashboard', label: 'Daily Reports Dashboard', icon: LayoutGrid, path: '/back-office/daily-report' },
    { id: 'create-report', label: 'Submit Daily Report', icon: FileText, path: '/back-office/daily-report/create' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/back-office/profile' }
  ],
  'ADMIN': [
    { id: 'dashboard', label: 'Daily Reports Dashboard', icon: LayoutGrid, path: '/back-office/daily-report' },
    { id: 'create-report', label: 'Submit Daily Report', icon: FileText, path: '/back-office/daily-report/create' },
    { id: 'profile', label: 'My Profile', icon: UserCircle, path: '/back-office/profile' }
  ],

  'Super Admin': [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/super-admin/dashboard' },
    { id: 'business-reports', label: 'Business Reports', icon: FileText, path: '/super-admin/reports' },

    { type: 'badge', label: 'APPROVALS' },
    { id: 'download-approvals', label: 'Download Approvals', icon: Download, path: '/super-admin/download-approvals' },
    { id: 'backoffice-report', label: 'Back Office Reports', icon: FileText, path: '/super-admin/backoffice-report' },
    { id: 'daily-reports', label: 'Daily Production Reports', icon: FileText, path: '/super-admin/daily-reports' },
    { id: 'purchase-indents', label: 'Purchase Order Approvals', icon: ClipboardCheck, path: '/super-admin/purchase-indents' },
    { id: 'salary-approval', label: 'Salary Approvals', icon: CreditCard, path: '/super-admin/salary-approval' },
    { id: 'exit-clearance', label: 'Exit Clearance (Read-Only)', icon: PackageCheck, path: '/super-admin/exit-clearance' },
    { id: 'hr-sops', label: "HR SOP's & Formats", icon: BookOpen, path: '/super-admin/hr-sops' },
    { id: 'attendance', label: 'Attendance Data', icon: Clock, path: '/super-admin/attendance' },
    { id: 'customer-complaints', label: 'Customer Complaints', icon: MessageSquare, path: '/super-admin/customer-complaints' },

    { type: 'badge', label: 'BUSINESS MANAGEMENT' },
    { id: 'database-backups', label: 'Database Backups', icon: Database, path: '/super-admin/database-backups' },
    { id: 'users', label: 'Users & Roles', icon: Users, path: '/super-admin/users' },
    { id: 'sessions', label: 'Active Sessions', icon: Monitor, path: '/super-admin/sessions' },
    { id: 'employees', label: 'Employees', icon: UserCheck, path: '/super-admin/employees' },
    { id: 'sales-target', label: 'Sales Targets', icon: Target, path: '/super-admin/sales-target' },
    { id: 'production-target', label: 'Production Targets', icon: Target, path: '/super-admin/production-target' },

    { type: 'badge', label: 'MASTER DATA' },
    { id: 'products', label: 'Products', icon: Package, path: '/super-admin/products' },
    { id: 'categories', label: 'Categories', icon: Grid, path: '/super-admin/categories' },
    { id: 'all-stock', label: 'All Stock', icon: Boxes, path: '/super-admin/all-stock' },

    { type: 'badge', label: 'ANALYTICS & REPORTS' },
    { id: 'map', label: 'Live User Map', icon: MapPin, path: '/super-admin/map' },
    { id: 'analytics-sales', label: 'Sales Analytics', icon: TrendingUp, path: '/super-admin/analytics/sales' },
    { id: 'analytics-finance', label: 'Finance Analytics', icon: Landmark, path: '/super-admin/analytics/finance' },
    { id: 'analytics-production', label: 'Production Analytics', icon: Cpu, path: '/super-admin/analytics/production' },
    { id: 'analytics-inventory', label: 'Inventory Analytics', icon: Database, path: '/super-admin/analytics/inventory' },
    { id: 'analytics-hr', label: 'HR Analytics', icon: Users, path: '/super-admin/analytics/hr' },
    { id: 'analytics-dispatch', label: 'Dispatch Analytics', icon: Truck, path: '/super-admin/analytics/dispatch' },
    { id: 'reports', label: 'Reports', icon: BarChart3, path: '/super-admin/reports' },
    { id: 'notifications', label: 'Notification Management', icon: Bell, path: '/super-admin/notifications' },
    { id: 'finance-expenses', label: 'Finance Expense', icon: Receipt, path: '/super-admin/finance-expenses' },
    { id: 'expense-management', label: 'Expense Management', icon: CreditCard, path: '/super-admin/expense-management' },
    { id: 'leave-approvals', label: 'Leave Approvals', icon: Calendar, path: '/super-admin/leave-approvals' }
  ]
};
