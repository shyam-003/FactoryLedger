import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  TrendingUp,
  Users,
  FileText,
  FileSpreadsheet,
  BookOpen,
  Calendar,
  CreditCard,
  Layers,
  CheckCircle2,
  Menu,
  X,
  ChevronRight,
  ArrowUpRight,
  Shield,
  Activity
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';

export default function LandingPage() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Features list
  const features = [
    {
      title: "Sales Management",
      desc: "Log orders, track dispatches, record payments, and manage outstanding balances easily.",
      icon: <FileText className="text-accent" size={24} />
    },
    {
      title: "Purchase Tracking",
      desc: "Monitor raw materials, track vendor bills, and stay on top of payment deadlines.",
      icon: <CreditCard className="text-accent" size={24} />
    },
    {
      title: "Expense Management",
      desc: "Categorize operational costs, utilities, and daily factory spending to find cost leaks.",
      icon: <TrendingUp className="text-accent" size={24} />
    },
    {
      title: "Employee & Attendance Management",
      desc: "Track worker shifts, manage attendance, and automate basic payroll and salary advances.",
      icon: <Users className="text-accent" size={24} />
    },
    {
      title: "Payment History",
      desc: "Keep a transparent log of all payments made to vendors and received from clients.",
      icon: <Activity className="text-accent" size={24} />
    },
    {
      title: "Financial Ledger",
      desc: "A centralized, dual-entry cashbook mapping every single transaction for absolute auditability.",
      icon: <BookOpen className="text-accent" size={24} />
    },
    {
      title: "Analytics & Reporting",
      desc: "Visualize monthly profitability, monitor cash flows, and forecast upcoming payables.",
      icon: <Layers className="text-accent" size={24} />
    },
    {
      title: "Excel Export",
      desc: "Download clean, formatted spreadsheets of ledger details and sales reports in one click.",
      icon: <FileSpreadsheet className="text-accent" size={24} />
    }
  ];

  // Benefits list
  const benefits = [
    {
      title: "Centralized Financial Records",
      desc: "No more scattered notebooks or messy Excel files. Keep your entire team aligned with a single, secure source of financial truth."
    },
    {
      title: "Real-Time Business Insights",
      desc: "Instantly see how your business is doing with auto-updated charts showing net profits, cash flow, and operating overheads."
    },
    {
      title: "Cash Flow Visibility",
      desc: "Track exactly how much money is coming in versus going out, so you never get caught short on raw material purchases."
    },
    {
      title: "Pending Payment Tracking",
      desc: "Automated tallies of client receivables and supplier payables with color-coded warning indicators."
    },
    {
      title: "Vendor & Client Management",
      desc: "Maintain complete transaction history per counterparty. Know exactly who owes you, who you owe, and build better relationships."
    }
  ];

  // Preview tab state
  const [activePreview, setActivePreview] = useState('dashboard');

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-foreground font-sans selection:bg-accent/10 flex flex-col justify-between">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#FAF8F5]/80 backdrop-blur-md border-b border-border transition-all">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-white font-extrabold text-sm shadow-sm">
              FL
            </div>
            <span className="text-lg font-bold tracking-tight text-foreground font-sans">
              Factory<span className="text-accent">Ledger</span>
            </span>
          </div>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-muted-foreground">
            <a href="#features" className="hover:text-foreground transition-colors">Features</a>
            <a href="#why-factoryledger" className="hover:text-foreground transition-colors">Benefits</a>
            <a href="#preview" className="hover:text-foreground transition-colors">Preview</a>
          </nav>

          <div className="hidden md:flex items-center gap-4">
            <Link to="/login">
              <Button variant="ghost" className="text-sm font-semibold h-9 px-4">
                Login
              </Button>
            </Link>
            <Link to="/register">
              <Button className="text-sm font-semibold h-9 px-4 bg-accent hover:bg-accent/90 text-white shadow-sm">
                Get Started
              </Button>
            </Link>
          </div>

          {/* Mobile Menu Trigger */}
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden p-2 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted"
            aria-label="Toggle Menu"
          >
            {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {/* Mobile Nav Menu */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-[#FAF8F5] border-b border-border px-6 py-4 flex flex-col gap-4 animate-fade-in">
            <a 
              href="#features" 
              onClick={() => setIsMobileMenuOpen(false)}
              className="font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
            >
              Features
            </a>
            <a 
              href="#why-factoryledger" 
              onClick={() => setIsMobileMenuOpen(false)}
              className="font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
            >
              Benefits
            </a>
            <a 
              href="#preview" 
              onClick={() => setIsMobileMenuOpen(false)}
              className="font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
            >
              Preview
            </a>
            <div className="border-t border-border pt-4 flex flex-col gap-2">
              <Link to="/login" onClick={() => setIsMobileMenuOpen(false)}>
                <Button variant="outline" className="w-full h-10 text-sm font-semibold">
                  Login
                </Button>
              </Link>
              <Link to="/register" onClick={() => setIsMobileMenuOpen(false)}>
                <Button className="w-full h-10 text-sm font-semibold bg-accent hover:bg-accent/90 text-white">
                  Get Started
                </Button>
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        
        {/* HERO SECTION */}
        <section className="relative py-20 lg:py-28 overflow-hidden bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE]">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            
            {/* Hero text */}
            <div className="lg:col-span-6 space-y-6 text-left">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-accent/10 text-accent border border-accent/20">
                <Shield size={12} /> Pure Accounting Security for Factories
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-foreground leading-[1.1] font-sans">
                Modern Financial Management for Manufacturing Businesses
              </h1>
              <p className="text-lg text-muted-foreground max-w-xl font-sans leading-relaxed">
                Manage sales, purchases, expenses, employees, payments, and cash flow from a single platform. Built specifically for operational transparency.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link to="/register">
                  <Button className="h-12 px-6 text-base font-semibold bg-accent hover:bg-accent/90 text-white rounded-lg shadow-md hover:shadow-lg transition-all flex items-center gap-2">
                    Get Started <ArrowRight size={18} />
                  </Button>
                </Link>
                <Link to="/login">
                  <Button variant="outline" className="h-12 px-6 text-base font-semibold border-border bg-white rounded-lg hover:bg-muted text-foreground transition-all">
                    Login
                  </Button>
                </Link>
              </div>
            </div>

            {/* Hero Visual Mockup */}
            <div className="lg:col-span-6 relative flex justify-center">
              <div className="w-full max-w-[540px] bg-white rounded-2xl border border-border shadow-xl overflow-hidden p-1.5 transition-all hover:shadow-2xl">
                {/* Simulated App Header */}
                <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-[#F5F2EE]/50 rounded-t-xl text-[11px] text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-400"></span>
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-400"></span>
                    <span className="w-2.5 h-2.5 rounded-full bg-green-400"></span>
                  </div>
                  <span className="font-mono text-[10px]">app.factoryledger.com/dashboard</span>
                  <div className="w-6"></div>
                </div>

                {/* Dashboard Mockup Content */}
                <div className="p-4 space-y-4 bg-[#FAF8F5]">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-foreground">Acme Ironworks</h4>
                      <p className="text-[9px] text-muted-foreground">Monthly Ledger Summary</p>
                    </div>
                    <span className="text-[9px] font-semibold bg-accent/15 text-accent px-2 py-0.5 rounded-full border border-accent/25">Owner Mode</span>
                  </div>

                  {/* Stat boxes */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-white p-2.5 rounded-lg border border-border">
                      <p className="text-[8px] font-medium text-muted-foreground">Total Sales</p>
                      <p className="text-xs font-bold text-foreground mt-0.5">₹14,20,500</p>
                      <span className="text-[7px] text-emerald-600 font-semibold">↑ 12% vs last month</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-border">
                      <p className="text-[8px] font-medium text-muted-foreground">Vendor Dues</p>
                      <p className="text-xs font-bold text-red-600 mt-0.5">₹3,45,200</p>
                      <span className="text-[7px] text-red-500 font-semibold">12 bills pending</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-border">
                      <p className="text-[8px] font-medium text-muted-foreground">Net Profit</p>
                      <p className="text-xs font-bold text-emerald-600 mt-0.5">₹5,12,800</p>
                      <span className="text-[7px] text-emerald-600 font-semibold">36% margin</span>
                    </div>
                  </div>

                  {/* Charts illustration */}
                  <div className="bg-white p-3 rounded-lg border border-[#E7E2DB] space-y-2">
                    <div className="flex items-center justify-between border-b border-border pb-1">
                      <span className="text-[9px] font-bold text-foreground">Cash Flow Trend</span>
                      <div className="flex gap-2 text-[7px] font-semibold">
                        <span className="flex items-center gap-0.5 text-emerald-600">● Money In</span>
                        <span className="flex items-center gap-0.5 text-red-500">● Expenses</span>
                      </div>
                    </div>
                    {/* Simulated SVG Graph */}
                    <svg className="w-full h-20 text-accent" viewBox="0 0 300 80">
                      <path d="M 0 60 Q 50 30 100 45 T 200 15 T 300 25" fill="none" stroke="#2F855A" strokeWidth="2" />
                      <path d="M 0 70 Q 50 50 100 55 T 200 40 T 300 50" fill="none" stroke="#DC2626" strokeWidth="1.5" strokeDasharray="3 2" />
                      <line x1="0" y1="75" x2="300" y2="75" stroke="#E7E2DB" strokeWidth="1" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </section>

        {/* FEATURES SECTION */}
        <section id="features" className="py-20 bg-white border-t border-b border-border">
          <div className="max-w-7xl mx-auto px-6 text-center space-y-12">
            
            <div className="max-w-2xl mx-auto space-y-3">
              <h2 className="text-xs font-bold tracking-widest text-accent uppercase">Powerful Capabilities</h2>
              <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground font-sans">
                Everything You Need to Run Your Factory Finances
              </h3>
              <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                Streamline operations, replace chaotic notebooks, and save accountant review hours with tools crafted for production-focused operations.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 text-left">
              {features.map((feat, idx) => (
                <Card key={idx} className="bg-[#FAF8F5] border border-border hover:shadow-md transition-all hover:bg-white duration-300">
                  <CardContent className="p-6 space-y-4">
                    <div className="w-10 h-10 rounded-lg bg-white border border-border flex items-center justify-center shadow-sm">
                      {feat.icon}
                    </div>
                    <div className="space-y-1">
                      <h4 className="font-bold text-foreground text-base tracking-tight">{feat.title}</h4>
                      <p className="text-xs text-muted-foreground leading-relaxed">{feat.desc}</p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

          </div>
        </section>

        {/* WHY FACTORYLEDGER SECTION */}
        <section id="why-factoryledger" className="py-20 bg-[#F5F2EE]/40">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
              
              <div className="lg:col-span-5 space-y-5 text-left">
                <span className="text-xs font-bold tracking-widest text-accent uppercase">Why FactoryLedger</span>
                <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground font-sans">
                  Built to Solve Real Manufacturing Pain Points
                </h3>
                <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                  Unlike generic SaaS accounting packages, FactoryLedger targets the physical flow of goods, raw material inputs, contract labor tracking, and supplier billing systems.
                </p>
                <div className="pt-2">
                  <Link to="/register">
                    <Button className="bg-accent hover:bg-accent/90 text-white font-semibold flex items-center gap-1.5 h-10">
                      Create Your Account <ChevronRight size={16} />
                    </Button>
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
                {benefits.map((benefit, idx) => (
                  <div key={idx} className={`p-5 rounded-xl border border-border bg-white ${idx === 0 ? 'sm:col-span-2' : ''} shadow-sm/30`}>
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="text-accent mt-0.5 shrink-0" size={18} />
                      <div className="space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">{benefit.title}</h4>
                        <p className="text-xs text-muted-foreground leading-relaxed">{benefit.desc}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

            </div>
          </div>
        </section>

        {/* DASHBOARD PREVIEW SECTION */}
        <section id="preview" className="py-20 bg-white border-t border-b border-border">
          <div className="max-w-7xl mx-auto px-6 text-center space-y-10">
            
            <div className="max-w-2xl mx-auto space-y-3">
              <span className="text-xs font-bold tracking-widest text-accent uppercase">Live Previews</span>
              <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground font-sans">
                A Firsthand Look at Your Workspace
              </h3>
              <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                Click on the tabs below to preview the actual interface and accounting views.
              </p>
            </div>

            {/* Tabs */}
            <div className="inline-flex bg-[#F5F2EE] p-1 rounded-xl border border-border mb-4 font-semibold text-xs sm:text-sm">
              <button
                onClick={() => setActivePreview('dashboard')}
                className={`px-4 py-2 rounded-lg transition-all ${activePreview === 'dashboard' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Dashboard Overview
              </button>
              <button
                onClick={() => setActivePreview('sales')}
                className={`px-4 py-2 rounded-lg transition-all ${activePreview === 'sales' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Sales Tracker
              </button>
              <button
                onClick={() => setActivePreview('ledger')}
                className={`px-4 py-2 rounded-lg transition-all ${activePreview === 'ledger' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Ledger Entries
              </button>
              <button
                onClick={() => setActivePreview('reports')}
                className={`px-4 py-2 rounded-lg transition-all ${activePreview === 'reports' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                Profit Reports
              </button>
            </div>

            {/* Interactive Preview Container */}
            <div className="max-w-4xl mx-auto bg-[#FAF8F5] border border-border rounded-xl shadow-lg overflow-hidden p-2">
              <div className="bg-white border border-border rounded-lg p-5 text-left min-h-[340px] flex flex-col justify-between">
                
                {activePreview === 'dashboard' && (
                  <div className="space-y-5 animate-fade-in">
                    <div className="flex justify-between items-center border-b border-border pb-3">
                      <div>
                        <h4 className="text-base font-bold text-foreground">Dashboard Analytics</h4>
                        <p className="text-[11px] text-muted-foreground">General financial stance for this billing cycle</p>
                      </div>
                      <span className="text-xs bg-[#F5F2EE] border border-border text-muted-foreground font-semibold px-2.5 py-1 rounded-md">Last 30 Days</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="bg-[#FAF8F5] border border-border p-4 rounded-xl">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Total Sales Invoiced</span>
                        <div className="text-xl font-extrabold text-foreground mt-1">₹8,92,400</div>
                        <p className="text-[9px] text-emerald-600 mt-1 font-medium">↑ 8% from last cycle</p>
                      </div>
                      <div className="bg-[#FAF8F5] border border-border p-4 rounded-xl">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Total Raw Materials</span>
                        <div className="text-xl font-extrabold text-foreground mt-1">₹3,10,200</div>
                        <p className="text-[9px] text-muted-foreground mt-1">Operational overheads included</p>
                      </div>
                      <div className="bg-[#FAF8F5] border border-border p-4 rounded-xl">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Net Cash Position</span>
                        <div className="text-xl font-extrabold text-emerald-600 mt-1">+ ₹5,82,200</div>
                        <p className="text-[9px] text-emerald-600 mt-1 font-medium">Healthy business state</p>
                      </div>
                    </div>

                    <div className="bg-[#FAF8F5] p-3 rounded-lg border border-border text-xs text-muted-foreground flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                      <span><strong>Real-time Status:</strong> Out of 14 logged client sales, 12 payments are fully cleared. ₹1.2L is pending collections.</span>
                    </div>
                  </div>
                )}

                {activePreview === 'sales' && (
                  <div className="space-y-4 animate-fade-in">
                    <div className="flex justify-between items-center border-b border-border pb-3">
                      <div>
                        <h4 className="text-base font-bold text-foreground">Sales Registry</h4>
                        <p className="text-[11px] text-muted-foreground">Detailed log of clients and order statuses</p>
                      </div>
                      <button className="text-xs text-accent font-semibold flex items-center gap-1">View Full Sales Registry <ArrowUpRight size={14} /></button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="text-muted-foreground border-b border-border font-semibold">
                            <th className="py-2 pr-2">Client Name</th>
                            <th className="py-2 px-2">Work Description</th>
                            <th className="py-2 px-2 text-right">Invoiced Amount</th>
                            <th className="py-2 px-2 text-right">Due Balance</th>
                            <th className="py-2 pl-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          <tr>
                            <td className="py-2.5 pr-2 font-bold text-foreground">Apex Steel Co.</td>
                            <td className="py-2.5 px-2 text-muted-foreground">15 Tons MS Angles dispatch</td>
                            <td className="py-2.5 px-2 text-right font-semibold">₹4,50,000</td>
                            <td className="py-2.5 px-2 text-right text-muted-foreground">₹0</td>
                            <td className="py-2.5 pl-2 text-right"><span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Paid</span></td>
                          </tr>
                          <tr>
                            <td className="py-2.5 pr-2 font-bold text-foreground">Supreme Plastics</td>
                            <td className="py-2.5 px-2 text-muted-foreground">Custom molding setup & run</td>
                            <td className="py-2.5 px-2 text-right font-semibold">₹2,80,000</td>
                            <td className="py-2.5 px-2 text-right text-orange-600 font-bold">₹80,000</td>
                            <td className="py-2.5 pl-2 text-right"><span className="px-2 py-0.5 rounded text-[10px] font-bold bg-orange-50 text-orange-700 border border-orange-200">Partial</span></td>
                          </tr>
                          <tr>
                            <td className="py-2.5 pr-2 font-bold text-foreground">Vanguard Motors</td>
                            <td className="py-2.5 px-2 text-muted-foreground">Die cast parts batch #109</td>
                            <td className="py-2.5 px-2 text-right font-semibold">₹1,62,400</td>
                            <td className="py-2.5 px-2 text-right text-red-600 font-bold">₹1,62,400</td>
                            <td className="py-2.5 pl-2 text-right"><span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">Pending</span></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activePreview === 'ledger' && (
                  <div className="space-y-4 animate-fade-in">
                    <div className="flex justify-between items-center border-b border-border pb-3">
                      <div>
                        <h4 className="text-base font-bold text-foreground">Financial Cash Ledger</h4>
                        <p className="text-[11px] text-muted-foreground">Complete record of factory inflows and outflows</p>
                      </div>
                      <span className="text-[10px] font-bold bg-accent/15 text-accent px-2 py-0.5 rounded border border-accent/20">Double Entry Ledger</span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="text-muted-foreground border-b border-border font-semibold">
                            <th className="py-2 pr-2">Date</th>
                            <th className="py-2 px-2">Type</th>
                            <th className="py-2 px-2">Description</th>
                            <th className="py-2 px-2 text-right">Debit (Out)</th>
                            <th className="py-2 px-2 text-right">Credit (In)</th>
                            <th className="py-2 pl-2 text-right">Running Cash</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          <tr>
                            <td className="py-2.5 pr-2 text-muted-foreground">22 Jun 2026</td>
                            <td className="py-2.5 px-2 font-semibold">Sale Dispatch</td>
                            <td className="py-2.5 px-2 text-muted-foreground text-ellipsis overflow-hidden max-w-[120px]">Payment - Apex Steel</td>
                            <td className="py-2.5 px-2 text-right text-muted-foreground">—</td>
                            <td className="py-2.5 px-2 text-right text-emerald-600 font-bold">+ ₹4,50,000</td>
                            <td className="py-2.5 pl-2 text-right font-semibold">₹12,45,000</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 pr-2 text-muted-foreground">20 Jun 2026</td>
                            <td className="py-2.5 px-2 font-semibold">Purchase</td>
                            <td className="py-2.5 px-2 text-muted-foreground text-ellipsis overflow-hidden max-w-[120px]">Purchase - MS Sheet coils</td>
                            <td className="py-2.5 px-2 text-right text-red-600 font-bold">- ₹1,80,000</td>
                            <td className="py-2.5 px-2 text-right text-muted-foreground">—</td>
                            <td className="py-2.5 pl-2 text-right font-semibold">₹7,95,000</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 pr-2 text-muted-foreground">18 Jun 2026</td>
                            <td className="py-2.5 px-2 font-semibold">Salary</td>
                            <td className="py-2.5 px-2 text-muted-foreground text-ellipsis overflow-hidden max-w-[120px]">Machine operator salaries</td>
                            <td className="py-2.5 px-2 text-right text-red-600 font-bold">- ₹1,12,000</td>
                            <td className="py-2.5 px-2 text-right text-muted-foreground">—</td>
                            <td className="py-2.5 pl-2 text-right font-semibold">₹9,75,000</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activePreview === 'reports' && (
                  <div className="space-y-4 animate-fade-in">
                    <div className="flex justify-between items-center border-b border-border pb-3">
                      <div>
                        <h4 className="text-base font-bold text-foreground">Monthly Profit Trend</h4>
                        <p className="text-[11px] text-muted-foreground">Rolling view of factory margin efficiency</p>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">↑ Profit Margins Stable</span>
                    </div>

                    <div className="h-44 w-full relative pt-2">
                      {/* Simple visual SVG chart for Reports */}
                      <svg className="w-full h-full" viewBox="0 0 500 150">
                        <defs>
                          <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#4F7A6A" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="#4F7A6A" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <path d="M 0 140 L 0 90 Q 100 40 200 70 T 400 30 T 500 10 L 500 140 Z" fill="url(#chartGrad)" />
                        <path d="M 0 90 Q 100 40 200 70 T 400 30 T 500 10" fill="none" stroke="#4F7A6A" strokeWidth="3" />
                        <line x1="0" y1="140" x2="500" y2="140" stroke="#E7E2DB" strokeWidth="1" />
                        
                        {/* Data dots */}
                        <circle cx="200" cy="70" r="4" fill="#4F7A6A" />
                        <text x="200" y="55" fontSize="10" fontWeight="bold" fill="#1F2937" textAnchor="middle">₹5.1L Net Profit</text>

                        <circle cx="400" cy="30" r="4" fill="#4F7A6A" />
                        <text x="400" y="15" fontSize="10" fontWeight="bold" fill="#1F2937" textAnchor="middle">₹6.4L Net Profit</text>
                      </svg>
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-border mt-auto flex justify-between items-center text-xs text-muted-foreground">
                  <span>Interactive Demonstration</span>
                  <Link to="/register">
                    <Button variant="outline" className="h-8 text-xs font-semibold gap-1.5 bg-white border-border hover:bg-muted text-foreground">
                      Start Managing Finances <ChevronRight size={14} />
                    </Button>
                  </Link>
                </div>

              </div>
            </div>

          </div>
        </section>

        {/* CALL TO ACTION SECTION */}
        <section className="py-20 bg-gradient-to-b from-[#F5F2EE] to-[#FAF8F5] border-t border-border">
          <div className="max-w-4xl mx-auto px-6 text-center space-y-6">
            <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground font-sans">
              Take Control of Your Factory Finances
            </h3>
            <p className="text-muted-foreground text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
              Join dozens of manufacturing business owners who have replaced paperwork and spreadsheets with modern, automated tracking.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
              <Link to="/register">
                <Button className="h-12 px-6 text-base font-semibold bg-accent hover:bg-accent/90 text-white rounded-lg shadow-md hover:shadow-lg transition-all flex items-center gap-2">
                  Start Managing Finances <ArrowRight size={18} />
                </Button>
              </Link>
              <Link to="/login">
                <Button variant="outline" className="h-12 px-6 text-base font-semibold border-border bg-white rounded-lg hover:bg-muted text-foreground transition-all">
                  Login
                </Button>
              </Link>
            </div>
          </div>
        </section>

      </main>

      {/* Footer */}
      <footer className="bg-[#F5F2EE] border-t border-border py-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-accent flex items-center justify-center text-white font-extrabold text-xs shadow-sm">
              FL
            </div>
            <span className="font-bold tracking-tight text-foreground text-sm">
              FactoryLedger
            </span>
          </div>

          <p className="text-xs text-muted-foreground text-center md:text-left">
            &copy; {new Date().getFullYear()} FactoryLedger. All rights reserved.
          </p>

          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors font-medium"
          >
            <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
              <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
            </svg>
            GitHub Link
          </a>
        </div>
      </footer>
    </div>
  );
}
