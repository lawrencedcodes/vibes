import { useState } from 'react';
import { Droplets, Menu, X } from 'lucide-react';

const NAV_LINKS = [
  { href: '#briefing', label: 'Briefing' },
  { href: '#blueprints', label: 'Blueprints' },
  { href: '#animations', label: 'Live Nodes' },
  { href: '#simulator', label: 'Stress-Test Simulator' },
  { href: '#economics', label: 'Economics & Roadmap' },
  { href: '#governance', label: 'Governance' },
];

export function HeaderNav() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="dossier-container site-header__inner">
        <a href="#top" className="brand-crest" aria-label="Republic of Djibouti Water Resilience Dossier home">
          <div className="brand-crest__seal" aria-hidden="true">
            <Droplets size={20} strokeWidth={2.2} />
          </div>
          <div className="brand-crest__text">
            <span className="brand-crest__eyebrow">
              République de Djibouti · Ministerial Engineering Dossier
            </span>
            <span className="brand-crest__title">
              Sovereign Distributed Water Resilience
            </span>
          </div>
        </a>

        <button
          type="button"
          className="header-nav__toggle"
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={18} /> : <Menu size={18} />}
          <span>Menu</span>
        </button>

        <nav
          id="primary-navigation"
          className={`header-nav ${menuOpen ? 'header-nav--open' : ''}`}
          aria-label="Dossier sections"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="header-nav__link"
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}
