import React, { useMemo, useState } from 'react';
import { PRODUCTS, SUBSCRIPTION_PLANS, type Product } from './data';
import { useRevealOnScroll, useTilt3D } from './motion';
import { clearEnquiries, loadEnquiries, saveEnquiry, type EnquiryRecord } from './storage';

type Page = 'home' | 'products' | 'subscriptions' | 'about' | 'contact' | 'dashboard';
type CategoryFilter = 'All' | Product['category'];
type SortOrder = 'default' | 'price-asc' | 'price-desc' | 'cycle-asc';

const NAV_ITEMS: Array<{ id: Page; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'products', label: 'Products' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
  { id: 'dashboard', label: 'Customer Dashboard' },
];

function TiltProductCard({ product, onEnquire }: { product: Product; onEnquire: () => void }) {
  const tilt = useTilt3D(6);
  return (
    <article
      className="card card-interactive"
      style={tilt.style}
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={tilt.onMouseLeave}
    >
      <span className="muted" style={{ textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.08em' }}>
        {product.category}
      </span>
      <h3 style={{ margin: '0.35rem 0 0.5rem' }}>{product.name}</h3>
      <p className="muted" style={{ minHeight: '3rem' }}>{product.description}</p>
      <p className="muted" style={{ fontSize: '0.84rem' }}>
        Pack: {product.weightGrams}g • Cycle: ~{product.harvestCycleDays} days
      </p>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem' }}>
        <div>
          <strong style={{ fontSize: '1.15rem' }}>₹{product.illustrativePriceInr}</strong>{' '}
          <span className="muted" style={{ fontSize: '0.8rem' }}>(illustrative)</span>
        </div>
        <button type="button" className="btn btn-outline" onClick={onEnquire}>
          Enquire
        </button>
      </div>
    </article>
  );
}

export function App() {
  const [page, setPage] = useState<Page>('home');
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>(() => loadEnquiries());
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [sortBy, setSortBy] = useState<SortOrder>('default');
  const [selectedPlanId, setSelectedPlanId] = useState<string>(SUBSCRIPTION_PLANS[0].id);

  // Contact form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [locality, setLocality] = useState('');
  const [interestPlan, setInterestPlan] = useState(SUBSCRIPTION_PLANS[0].name);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const revealHeroGrid = useRevealOnScroll<HTMLDivElement>();

  const filteredProducts = useMemo(() => {
    const base = category === 'All' ? [...PRODUCTS] : PRODUCTS.filter((p) => p.category === category);
    if (sortBy === 'price-asc') return base.sort((a, b) => a.illustrativePriceInr - b.illustrativePriceInr);
    if (sortBy === 'price-desc') return base.sort((a, b) => b.illustrativePriceInr - a.illustrativePriceInr);
    if (sortBy === 'cycle-asc') return base.sort((a, b) => a.harvestCycleDays - b.harvestCycleDays);
    return base;
  }, [category, sortBy]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (fullName.trim().length < 2) {
      setFormError('Please enter a full name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!/^\d{10}$/.test(phone.trim())) {
      setFormError('Please enter a valid 10-digit synthetic phone number.');
      return;
    }
    if (locality.trim().length < 2) {
      setFormError('Please enter your Hyderabad locality.');
      return;
    }

    const saved = saveEnquiry({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      locality: locality.trim(),
      interestPlan,
      notes: notes.trim(),
    });
    setEnquiries(loadEnquiries());
    setFormSuccess(`Synthetic enquiry ${saved.id} saved locally in browser storage.`);
    setFullName('');
    setEmail('');
    setPhone('');
    setLocality('');
    setNotes('');
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-dot" aria-hidden="true" />
            <span>GreenSprout • Hyderabad</span>
          </div>
          <nav className="nav" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={page === item.id ? 'page' : undefined}
                onClick={() => setPage(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="container">
        <div className="banner" role="note">
          Prototype Notice: Synthetic test environment only. No payment processing, no real outreach, and all
          prices shown are illustrative sample figures (not owner-approved quotations).
        </div>

        {page === 'home' && (
          <section>
            <div className="hero">
              <div>
                <span className="hero-eyebrow">Hyderabad Controlled-Environment Hydroponics</span>
                <h1>Crisp, Living Greens. Grown Without Soil.</h1>
                <p>
                  GreenSprout explores temperature-managed NFT &amp; DWC leafy greens tailored for
                  Hyderabad&apos;s climate—harvested clean with roots intact.
                </p>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn" onClick={() => setPage('products')}>
                    Explore Catalogue
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setPage('contact')}>
                    Submit Test Enquiry
                  </button>
                </div>
              </div>

              <div className="hero-stage" aria-hidden="true">
                <div className="hero-orb">
                  <span style={{ fontSize: '0.75rem', color: '#8ce9b1', letterSpacing: '0.08em' }}>
                    ROOT-ZONE MONITORED
                  </span>
                  <strong style={{ fontSize: '1.35rem', margin: '0.35rem 0' }}>28–40 Day</strong>
                  <span style={{ fontSize: '0.88rem', color: '#d0e4d7' }}>
                    Clean harvest cycle in closed-loop nutrient channels
                  </span>
                </div>
                <div className="hero-float-chip chip-top">EC / pH Balanced</div>
                <div className="hero-float-chip chip-bottom">Zero Soil Pathogens</div>
              </div>
            </div>

            <div className="marquee-wrap" aria-hidden="true">
              <div className="marquee-track">
                <span>Butterhead Lettuce</span>
                <span>•</span>
                <span>Romaine Crunch</span>
                <span>•</span>
                <span>Lollo Rosso</span>
                <span>•</span>
                <span>Hydroponic Baby Spinach</span>
                <span>•</span>
                <span>Sweet Italian Basil</span>
                <span>•</span>
                <span>Butterhead Lettuce</span>
                <span>•</span>
                <span>Romaine Crunch</span>
                <span>•</span>
                <span>Lollo Rosso</span>
              </div>
            </div>

            <div
              ref={revealHeroGrid.ref}
              className={`grid reveal ${revealHeroGrid.visible ? 'is-visible' : ''}`}
            >
              {PRODUCTS.slice(0, 3).map((p) => (
                <TiltProductCard key={p.id} product={p} onEnquire={() => setPage('contact')} />
              ))}
            </div>
          </section>
        )}

        {page === 'products' && (
          <section>
            <div className="filter-bar">
              <div>
                <h2 style={{ margin: 0 }}>Product Catalogue</h2>
                <p className="muted" style={{ margin: '0.2rem 0 0' }}>
                  Illustrative sample data for prototype evaluation.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {(['All', 'Lettuce', 'Leafy Greens', 'Herbs'] as CategoryFilter[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`pill ${category === cat ? 'active' : ''}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
                <select
                  aria-label="Sort products"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOrder)}
                  style={{ padding: '0.4rem 0.65rem', borderRadius: '999px', border: '1px solid var(--border)' }}
                >
                  <option value="default">Sort: Featured</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="cycle-asc">Fastest Harvest Cycle</option>
                </select>
              </div>
            </div>

            <div className="grid">
              {filteredProducts.map((p) => (
                <TiltProductCard key={p.id} product={p} onEnquire={() => setPage('contact')} />
              ))}
            </div>
          </section>
        )}

        {page === 'subscriptions' && (
          <section>
            <h2>Weekly Household Subscription Plans</h2>
            <p className="muted">Select a package to pre-fill your synthetic enquiry. No payment is processed.</p>
            <div className="grid">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                return (
                  <article
                    key={plan.id}
                    className="card card-interactive"
                    style={{
                      borderColor: isSelected ? 'var(--accent)' : undefined,
                      boxShadow: isSelected ? 'var(--shadow-3d)' : undefined,
                    }}
                  >
                    <h3>{plan.name}</h3>
                    <p className="muted">{plan.cadence}</p>
                    <p>{plan.contents}</p>
                    <p>
                      <strong style={{ fontSize: '1.25rem' }}>₹{plan.illustrativePriceInr}/mo</strong>
                    </p>
                    <p className="muted" style={{ fontSize: '0.82rem' }}>{plan.note}</p>
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setSelectedPlanId(plan.id);
                          setInterestPlan(plan.name);
                          setPage('contact');
                        }}
                      >
                        Enquire About Plan
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {page === 'about' && (
          <section>
            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <h2>About GreenSprout (Hyderabad)</h2>
              <p>
                GreenSprout is a fictional controlled-environment agriculture concept exploring NFT and DWC
                hydroponics tailored to Hyderabad&apos;s warm semi-arid climate, with focus on root-zone
                thermal management and clean harvest handling.
              </p>
              <p className="muted">
                Note: Market demand, electricity tariff classification, and commercial unit economics remain
                subject to local validation.
              </p>
            </div>
            <div className="grid">
              <article className="card">
                <h3>1. Seeding &amp; Nursery</h3>
                <p className="muted">Clean coco-peat / rockwool plugs germinated under controlled humidity.</p>
              </article>
              <article className="card">
                <h3>2. NFT Channel Growth</h3>
                <p className="muted">Recirculating EC/pH-balanced nutrient film with root-zone cooling.</p>
              </article>
              <article className="card">
                <h3>3. Same-Day Harvest</h3>
                <p className="muted">Cut or packed with roots intact for local Hyderabad household delivery.</p>
              </article>
            </div>
          </section>
        )}

        {page === 'contact' && (
          <section className="card" style={{ maxWidth: '640px' }}>
            <h2>Subscription Enquiry (Synthetic Test Data Only)</h2>
            {formError && (
              <div className="alert-error" role="alert">
                {formError}
              </div>
            )}
            {formSuccess && (
              <div className="alert-success" role="status">
                {formSuccess}
              </div>
            )}
            <form onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="fullName">Full Name</label>
                <input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Test User"
                />
              </div>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. test@example.com"
                />
              </div>
              <div className="field">
                <label htmlFor="phone">10-Digit Phone (Synthetic)</label>
                <input
                  id="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9000000001"
                />
              </div>
              <div className="field">
                <label htmlFor="locality">Hyderabad Locality</label>
                <input
                  id="locality"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="e.g. Jubilee Hills"
                />
              </div>
              <div className="field">
                <label htmlFor="interestPlan">Plan Interest</label>
                <select
                  id="interestPlan"
                  value={interestPlan}
                  onChange={(e) => setInterestPlan(e.target.value)}
                >
                  {SUBSCRIPTION_PLANS.map((plan) => (
                    <option key={plan.id} value={plan.name}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="notes">Notes (Optional)</label>
                <textarea
                  id="notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <button type="submit" className="btn">
                Save Test Enquiry
              </button>
            </form>
          </section>
        )}

        {page === 'dashboard' && (
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2>Customer Interest Dashboard ({enquiries.length})</h2>
              {enquiries.length > 0 && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    clearEnquiries();
                    setEnquiries([]);
                  }}
                >
                  Clear Test Data
                </button>
              )}
            </div>
            {enquiries.length === 0 ? (
              <div className="card">
                <p className="muted">No synthetic enquiries submitted yet. Use the Contact page to add one.</p>
              </div>
            ) : (
              <div className="grid">
                {enquiries.map((item) => (
                  <article key={item.id} className="card">
                    <h3>{item.fullName}</h3>
                    <p className="muted">
                      {item.locality} • {item.interestPlan}
                    </p>
                    <p className="muted">
                      {item.email} • {item.phone}
                    </p>
                    {item.notes && <p>{item.notes}</p>}
                    <p className="muted" style={{ fontSize: '0.8rem' }}>
                      ID: {item.id}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
