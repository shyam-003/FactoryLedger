import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from './ui/Button';

export default function AuthHeader() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-[#FAF8F5]/80 backdrop-blur-md border-b border-border transition-all">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-white font-extrabold text-sm shadow-sm">
            FL
          </div>
          <span className="text-lg font-bold tracking-tight text-foreground font-sans">
            Factory<span className="text-accent">Ledger</span>
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-muted-foreground">
          <a href="/#features" className="hover:text-foreground transition-colors">Features</a>
          <a href="/#why-factoryledger" className="hover:text-foreground transition-colors">Benefits</a>
          <a href="/#preview" className="hover:text-foreground transition-colors">Preview</a>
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
            href="/#features"
            onClick={() => setIsMobileMenuOpen(false)}
            className="font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
          >
            Features
          </a>
          <a
            href="/#why-factoryledger"
            onClick={() => setIsMobileMenuOpen(false)}
            className="font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
          >
            Benefits
          </a>
          <a
            href="/#preview"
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
  );
}
