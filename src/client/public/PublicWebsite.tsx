import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Menu as MenuIcon,
  Phone,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import {
  EmptyState,
  ErrorBanner,
  ImageWithFallback,
  LoadingRows,
  StatusLabel,
  SuccessBanner,
} from '../components/UiPrimitives.tsx';
import { formatPkr, todayPktDate } from '../../shared/types.ts';

type PublicPage = 'home' | 'menu' | 'reserve' | 'events' | 'policies' | 'contact';

interface DiningZone {
  id: number;
  name: string;
  zoneType: string;
  capacity: number;
  description: string | null;
}

interface MenuCategory {
  id: number;
  name: string;
  description: string | null;
}

interface MenuItem {
  id: number;
  categoryId: number;
  name: string;
  description: string;
  pricePaisa: number;
  imageUrl: string | null;
  dietaryTags: string | null;
  modifiersJson: Array<{ name: string; pricePaisa: number }>;
  isAvailable: boolean;
  isFeatured: boolean;
}

interface PublicOverview {
  zones: DiningZone[];
  featuredDishes: MenuItem[];
  policies: {
    operatingHours: { openTime?: string; closeTime?: string } | null;
    maxOnlinePartySize: number | null;
    defaultDurationMins: number | null;
    cancellationPolicy: { summary?: string } | null;
    depositPolicy: { summary?: string } | null;
    discountRule: { thresholdPaisa?: number; discountPercent?: number } | null;
  };
}

export function PublicWebsite({
  onOpenStaffPortal,
}: {
  onOpenStaffPortal: () => void;
}) {
  const [page, setPage] = useState<PublicPage>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<PublicOverview | null>(null);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Menu filters
  const [selectedCat, setSelectedCat] = useState<number | 'all'>('all');
  const [menuSearch, setMenuSearch] = useState('');

  // Table reservation form state
  const [resForm, setResForm] = useState({
    customerName: '',
    phone: '',
    email: '',
    reservationDate: todayPktDate(),
    reservationTime: '19:30',
    guestCount: 4,
    zoneId: '',
    seatingPreference: '',
    specialRequests: '',
  });
  const [resIdempotencyKey, setResIdempotencyKey] = useState(() =>
    crypto.randomUUID()
  );
  const [resChecking, setResChecking] = useState(false);
  const [resAvailMsg, setResAvailMsg] = useState<{
    available: boolean;
    text: string;
    redirectEvent?: boolean;
  } | null>(null);
  const [resSubmitting, setResSubmitting] = useState(false);
  const [resError, setResError] = useState<string | null>(null);
  const [resConfirmed, setResConfirmed] = useState<{
    referenceCode: string;
    reservationDate: string;
    reservationTime: string;
    guestCount: number;
    status: string;
  } | null>(null);

  // Event enquiry form state
  const [evtForm, setEvtForm] = useState({
    customerName: '',
    phone: '',
    email: '',
    eventType: 'wedding',
    eventDate: todayPktDate(),
    startTime: '19:00',
    durationHours: 4,
    guestCount: 80,
    venueId: '',
    packagePreference: '',
    cateringRequirements: '',
    additionalServices: '',
    estimatedBudgetPkr: '',
    specialRequests: '',
  });
  const [evtIdempotencyKey, setEvtIdempotencyKey] = useState(() =>
    crypto.randomUUID()
  );
  const [evtSubmitting, setEvtSubmitting] = useState(false);
  const [evtError, setEvtError] = useState<string | null>(null);
  const [evtConfirmed, setEvtConfirmed] = useState<{
    referenceCode: string;
    eventType: string;
    eventDate: string;
    guestCount: number;
    status: string;
  } | null>(null);

  // Booking lookup widget state
  const [lookupRef, setLookupRef] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<{
    type: string;
    referenceCode: string;
    customerName: string;
    date: string;
    time: string;
    guestCount: number;
    status: string;
    latestQuotation?: {
      finalTotalPaisa: number;
      discountPaisa: number;
      isProvisional: boolean;
    } | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingInitial(true);
    Promise.all([
      apiFetch<PublicOverview>('/api/public/overview'),
      apiFetch<{ categories: MenuCategory[]; items: MenuItem[] }>('/api/public/menu'),
    ])
      .then(([ov, menu]) => {
        if (!active) return;
        setOverview(ov);
        setCategories(menu.categories);
        setMenuItems(menu.items);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load restaurant data.'
        );
      })
      .finally(() => {
        if (active) setLoadingInitial(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function navigateTo(next: PublicPage) {
    setPage(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const diningZones = useMemo(
    () =>
      (overview?.zones ?? []).filter(
        (z) => z.zoneType === 'dining' || z.zoneType === 'both'
      ),
    [overview]
  );

  const eventVenues = useMemo(
    () =>
      (overview?.zones ?? []).filter(
        (z) => z.zoneType === 'event_venue' || z.zoneType === 'both'
      ),
    [overview]
  );

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCat !== 'all' && item.categoryId !== selectedCat) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [menuItems, selectedCat, menuSearch]);

  async function handleCheckAvailability() {
    setResChecking(true);
    setResAvailMsg(null);
    setResError(null);
    try {
      const check = await apiFetch<{
        available: boolean;
        reason?: string;
        redirectToEventEnquiry?: boolean;
      }>('/api/public/reservations/check', {
        method: 'POST',
        body: JSON.stringify({
          reservationDate: resForm.reservationDate,
          reservationTime: resForm.reservationTime,
          guestCount: Number(resForm.guestCount),
          zoneId: resForm.zoneId ? Number(resForm.zoneId) : null,
        }),
      });
      setResAvailMsg({
        available: check.available,
        text: check.available
          ? 'A table is available for your selected date, time, and party size.'
          : check.reason || 'Requested slot is unavailable.',
        redirectEvent: check.redirectToEventEnquiry,
      });
    } catch (err) {
      setResError(err instanceof Error ? err.message : 'Availability check failed.');
    } finally {
      setResChecking(false);
    }
  }

  async function handleReservationSubmit(e: React.FormEvent) {
    e.preventDefault();
    setResSubmitting(true);
    setResError(null);
    try {
      const res = await apiFetch<{
        reservation: {
          referenceCode: string;
          reservationDate: string;
          reservationTime: string;
          guestCount: number;
          status: string;
        };
      }>('/api/public/reservations', {
        method: 'POST',
        body: JSON.stringify({
          ...resForm,
          guestCount: Number(resForm.guestCount),
          zoneId: resForm.zoneId ? Number(resForm.zoneId) : null,
          idempotencyKey: resIdempotencyKey,
        }),
      });
      setResConfirmed(res.reservation);
      setResIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      const e2 = err as Error & { redirectToEventEnquiry?: boolean };
      setResError(e2.message);
      if (e2.redirectToEventEnquiry) {
        setResAvailMsg({
          available: false,
          text: e2.message,
          redirectEvent: true,
        });
      }
    } finally {
      setResSubmitting(false);
    }
  }

  async function handleEventSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEvtSubmitting(true);
    setEvtError(null);
    try {
      const res = await apiFetch<{
        eventBooking: {
          referenceCode: string;
          eventType: string;
          eventDate: string;
          guestCount: number;
          status: string;
        };
      }>('/api/public/events', {
        method: 'POST',
        body: JSON.stringify({
          ...evtForm,
          guestCount: Number(evtForm.guestCount),
          durationHours: Number(evtForm.durationHours),
          venueId: evtForm.venueId ? Number(evtForm.venueId) : null,
          idempotencyKey: evtIdempotencyKey,
        }),
      });
      setEvtConfirmed(res.eventBooking);
      setEvtIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      setEvtError(err instanceof Error ? err.message : 'Unable to submit enquiry.');
    } finally {
      setEvtSubmitting(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await apiFetch<NonNullable<typeof lookupResult>>(
        `/api/public/lookup?reference=${encodeURIComponent(lookupRef)}&phone=${encodeURIComponent(lookupPhone)}`
      );
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLookupLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#231F20]">
      {/* Top Bar Contract: Brand wordmark — 5 nav links — 1 primary action */}
      <header className="sticky top-0 z-40 bg-[#FAF7F2]/95 backdrop-blur border-b border-[#E5DDD0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="font-serif text-2xl font-semibold tracking-tight text-[#6E1E2B] whitespace-nowrap shrink-0"
          >
            Mövenpick
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C5450]">
            {(
              [
                ['menu', 'Menu'],
                ['reserve', 'Reserve Table'],
                ['events', 'Events'],
                ['policies', 'Policies'],
                ['contact', 'Contact'],
              ] as Array<[PublicPage, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigateTo(key)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  page === key
                    ? 'text-[#6E1E2B] border-[#6E1E2B]'
                    : 'border-transparent hover:text-[#231F20]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenStaffPortal}
              className="hidden sm:inline-flex px-4 py-2 text-xs font-medium text-white bg-[#6E1E2B] rounded hover:bg-[#54141F] transition-colors whitespace-nowrap shrink-0"
            >
              Staff Portal
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-[#231F20]"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E5DDD0] bg-[#FAF7F2] px-4 py-3 space-y-2">
            {(
              [
                ['home', 'Home'],
                ['menu', 'Menu'],
                ['reserve', 'Reserve Table'],
                ['events', 'Events'],
                ['policies', 'Policies & FAQs'],
                ['contact', 'Contact'],
              ] as Array<[PublicPage, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigateTo(key)}
                className="block w-full text-left py-2 text-sm font-medium text-[#231F20] hover:text-[#6E1E2B]"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={onOpenStaffPortal}
              className="w-full py-2.5 text-sm font-medium text-white bg-[#6E1E2B] rounded"
            >
              Staff Portal
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {loadError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <ErrorBanner message={loadError} />
          </div>
        )}

        {/* HOME PAGE */}
        {page === 'home' && (
          <div>
            {/* Editorial Hero */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
              <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-center">
                  <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-3">
                    Swiss Culinary Craft · Karachi Hospitality
                  </p>
                  <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.5rem] leading-[1.08] font-semibold text-[#231F20] mb-5">
                    Refined Dining & Celebrations Crafted Around the Table
                  </h1>
                  <p className="text-base text-[#5C5450] leading-relaxed mb-8 max-w-xl">
                    From heritage Zürich dishes and prime grill cuts to bespoke wedding
                    banquets and private corporate dining, experience warm Mövenpick
                    service in an atmosphere of quiet elegance.
                  </p>
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigateTo('reserve')}
                      className="px-6 py-3 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F] transition-colors whitespace-nowrap"
                    >
                      Reserve a Table
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('events')}
                      className="px-6 py-3 border border-[#6E1E2B] text-[#6E1E2B] text-sm font-medium rounded hover:bg-[#6E1E2B]/5 transition-colors whitespace-nowrap"
                    >
                      Enquire for Events
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7">
                  <div className="h-72 sm:h-96 lg:h-full min-h-[380px] rounded-md overflow-hidden border border-[#E5DDD0]">
                    <ImageWithFallback
                      src="/src/assets/images/hero_movenpick_dining_1797608989207.jpg"
                      alt="Mövenpick Main Dining Room interior"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Dining Spaces */}
            <section className="border-t border-[#E5DDD0] bg-[#F3EDE3]/60 py-14">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                  <div>
                    <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                      Spaces & Atmosphere
                    </p>
                    <h2 className="font-serif text-3xl font-semibold text-[#231F20]">
                      Dining Rooms & Private Venues
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('menu')}
                    className="text-sm font-medium text-[#6E1E2B] hover:underline whitespace-nowrap"
                  >
                    Explore Full Menu &rarr;
                  </button>
                </div>

                {loadingInitial ? (
                  <LoadingRows rows={3} />
                ) : (overview?.zones ?? []).length === 0 ? (
                  <EmptyState
                    title="Spaces Being Configured"
                    description="Dining zones and private halls can be configured from the Staff Management Portal."
                  />
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {(overview?.zones ?? []).map((zone) => (
                      <div
                        key={zone.id}
                        className="bg-white border border-[#E5DDD0] rounded-md p-6 flex flex-col justify-between"
                      >
                        <div>
                          <div className="text-xs text-[#5C5450] mb-2">
                            <span>
                              {zone.zoneType === 'event_venue'
                                ? 'Event Venue'
                                : zone.zoneType === 'both'
                                ? 'Dining & Private Events'
                                : 'À La Carte Dining'}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="tabular-nums">Up to {zone.capacity} guests</span>
                          </div>
                          <h3 className="font-serif text-xl font-semibold text-[#231F20] mb-2">
                            {zone.name}
                          </h3>
                          <p className="text-sm text-[#5C5450] leading-relaxed">
                            {zone.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigateTo(
                              zone.zoneType === 'event_venue' ? 'events' : 'reserve'
                            )
                          }
                          className="mt-5 text-xs font-medium text-[#6E1E2B] hover:underline text-left"
                        >
                          {zone.zoneType === 'event_venue'
                            ? 'Request Venue Quotation'
                            : 'Book This Zone'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Featured Culinary Highlights */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
                <div>
                  <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                    From the Kitchen
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-[#231F20]">
                    Signature Creations
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigateTo('menu')}
                  className="px-4 py-2 border border-[#D8CFC0] text-sm font-medium rounded hover:border-[#6E1E2B] transition-colors"
                >
                  View Complete Menu
                </button>
              </div>

              {loadingInitial ? (
                <LoadingRows rows={3} />
              ) : (overview?.featuredDishes ?? []).length === 0 ? (
                <EmptyState
                  title="Culinary Menu Pending"
                  description="Our kitchen team is finalizing the seasonal dishes. Browse again shortly or manage menu items in the Staff Portal."
                />
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {(overview?.featuredDishes ?? []).map((dish) => (
                    <div
                      key={dish.id}
                      className="bg-white border border-[#E5DDD0] rounded-md overflow-hidden flex flex-col"
                    >
                      <div className="aspect-[4/3] overflow-hidden bg-[#F3EDE3]">
                        <ImageWithFallback
                          src={dish.imageUrl}
                          alt={dish.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          {dish.dietaryTags && (
                            <p className="text-xs text-[#5C5450] mb-1">
                              {dish.dietaryTags}
                            </p>
                          )}
                          <h3 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
                            {dish.name}
                          </h3>
                          <p className="text-sm text-[#5C5450] line-clamp-3">
                            {dish.description}
                          </p>
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#EFE8DC] flex items-center justify-between">
                          <span className="text-sm font-semibold text-[#6E1E2B] tabular-nums">
                            {formatPkr(dish.pricePaisa)}
                          </span>
                          <button
                            type="button"
                            onClick={() => navigateTo('reserve')}
                            className="text-xs font-medium text-[#231F20] hover:text-[#6E1E2B]"
                          >
                            Dine With Us
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Events & Banquet Showcase + Booking Status Lookup */}
            <section className="border-t border-[#E5DDD0] bg-white py-14">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-6">
                  <div className="aspect-[16/10] rounded-md overflow-hidden border border-[#E5DDD0]">
                    <ImageWithFallback
                      src="/src/assets/images/event_banquet_hall_1797608991760.jpg"
                      alt="Grand Mövenpick Banquet Hall"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
                <div className="lg:col-span-6 space-y-5">
                  <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A]">
                    Weddings · Corporate Galas · Private Celebrations
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-[#231F20]">
                    Tailored Event Hospitality & Transparent Quotations
                  </h2>
                  <p className="text-sm text-[#5C5450] leading-relaxed">
                    Submit your event date, expected guest count, and catering preferences
                    for a formal quotation from our banquet team. Eligible event bookings
                    strictly exceeding <strong>PKR 100,000</strong> automatically receive
                    a <strong>10% booking privilege</strong>.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => navigateTo('events')}
                      className="px-5 py-2.5 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F]"
                    >
                      Submit Event Enquiry
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('policies')}
                      className="px-5 py-2.5 border border-[#D8CFC0] text-sm font-medium rounded hover:border-[#6E1E2B]"
                    >
                      Review Booking Policies
                    </button>
                  </div>

                  {/* Reference Status Lookup */}
                  <div className="pt-6 border-t border-[#E5DDD0]">
                    <h3 className="text-sm font-semibold text-[#231F20] mb-2">
                      Check Your Booking or Enquiry Status
                    </h3>
                    <form
                      onSubmit={handleLookup}
                      className="grid sm:grid-cols-3 gap-2.5"
                    >
                      <input
                        type="text"
                        required
                        placeholder="Ref (e.g., MP-RES-...)"
                        value={lookupRef}
                        onChange={(e) => setLookupRef(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Contact Phone"
                        value={lookupPhone}
                        onChange={(e) => setLookupPhone(e.target.value)}
                        className="px-3 py-2 text-xs border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                      />
                      <button
                        type="submit"
                        disabled={lookupLoading}
                        className="px-4 py-2 text-xs font-medium bg-[#231F20] text-white rounded hover:bg-black disabled:opacity-60"
                      >
                        {lookupLoading ? 'Checking...' : 'Check Status'}
                      </button>
                    </form>
                    {lookupError && (
                      <p className="text-xs text-rose-700 mt-2">{lookupError}</p>
                    )}
                    {lookupResult && (
                      <div className="mt-3 p-3 bg-[#FAF7F2] border border-[#E5DDD0] rounded text-xs flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold">
                            {lookupResult.referenceCode}
                          </span>
                          <span className="mx-1.5">·</span>
                          <span>{lookupResult.customerName}</span>
                          <span className="mx-1.5">·</span>
                          <span className="tabular-nums">
                            {lookupResult.date} at {lookupResult.time} ({lookupResult.guestCount} guests)
                          </span>
                        </div>
                        <StatusLabel status={lookupResult.status} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* MENU PAGE */}
        {page === 'menu' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="mb-8">
              <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                Culinary Offerings
              </p>
              <h1 className="font-serif text-4xl font-semibold text-[#231F20]">
                À La Carte Menu
              </h1>
              <p className="text-sm text-[#5C5450] mt-2 max-w-2xl">
                All prices are listed in Pakistani Rupees (PKR). Please inform our host
                team of any dietary requirements when reserving your table.
              </p>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#EFE8DC] rounded-md">
                <button
                  type="button"
                  onClick={() => setSelectedCat('all')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    selectedCat === 'all'
                      ? 'bg-white text-[#6E1E2B] shadow-sm'
                      : 'text-[#5C5450] hover:text-[#231F20]'
                  }`}
                >
                  All Courses
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCat(c.id)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      selectedCat === c.id
                        ? 'bg-white text-[#6E1E2B] shadow-sm'
                        : 'text-[#5C5450] hover:text-[#231F20]'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-[#5C5450] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Search dishes..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                />
              </div>
            </div>

            {loadingInitial ? (
              <LoadingRows rows={6} />
            ) : filteredMenu.length === 0 ? (
              <EmptyState
                title="No Dishes Match Your Filter"
                description="Try selecting another course category or clearing the search filter."
              />
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                {filteredMenu.map((item) => {
                  const catName =
                    categories.find((c) => c.id === item.categoryId)?.name ?? '';
                  return (
                    <div
                      key={item.id}
                      className="bg-white border border-[#E5DDD0] rounded-md p-5 flex gap-4"
                    >
                      <div className="w-28 h-24 sm:w-32 sm:h-28 shrink-0 rounded overflow-hidden bg-[#F3EDE3]">
                        <ImageWithFallback
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 flex flex-col justify-between min-w-0">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="font-serif text-xl font-semibold text-[#231F20]">
                              {item.name}
                            </h3>
                            <span className="text-sm font-semibold text-[#6E1E2B] tabular-nums shrink-0">
                              {formatPkr(item.pricePaisa)}
                            </span>
                          </div>
                          <div className="text-xs text-[#5C5450] mt-0.5 mb-2">
                            <span>{catName}</span>
                            {item.dietaryTags && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>{item.dietaryTags}</span>
                              </>
                            )}
                            {!item.isAvailable && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-rose-700 font-medium">
                                  Currently Unavailable
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-sm text-[#5C5450] leading-relaxed">
                            {item.description}
                          </p>
                          {item.modifiersJson && item.modifiersJson.length > 0 && (
                            <p className="text-xs text-[#5C5450] mt-2">
                              Optional enhancements:{' '}
                              {item.modifiersJson
                                .map((m) => `${m.name} (+${formatPkr(m.pricePaisa)})`)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TABLE RESERVATION PAGE */}
        {page === 'reserve' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="grid lg:grid-cols-12 gap-10">
              <div className="lg:col-span-5 space-y-6">
                <div>
                  <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                    Table Booking
                  </p>
                  <h1 className="font-serif text-4xl font-semibold text-[#231F20]">
                    Reserve a Table
                  </h1>
                  <p className="text-sm text-[#5C5450] mt-2 leading-relaxed">
                    Check live availability and submit your reservation request. New
                    bookings receive a unique reference and are confirmed by our
                    reception team.
                  </p>
                </div>

                <div className="rounded-md overflow-hidden border border-[#E5DDD0] aspect-[4/3]">
                  <ImageWithFallback
                    src="/src/assets/images/terrace_private_dining_1797608992046.jpg"
                    alt="Private Salon Seating"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="bg-white border border-[#E5DDD0] rounded-md p-5 text-xs space-y-2 text-[#5C5450]">
                  <div className="font-semibold text-[#231F20] text-sm">
                    Reservation Notes
                  </div>
                  <p>
                    Operating Hours:{' '}
                    {overview?.policies.operatingHours
                      ? `${overview.policies.operatingHours.openTime} – ${overview.policies.operatingHours.closeTime} PKT`
                      : 'Pending Administrator configuration'}
                  </p>
                  <p>
                    Online Party Limit:{' '}
                    {overview?.policies.maxOnlinePartySize
                      ? `Up to ${overview.policies.maxOnlinePartySize} guests`
                      : 'Standard table capacity applies'}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7">
                {resConfirmed ? (
                  <div className="bg-white border border-[#E5DDD0] rounded-md p-8 space-y-5">
                    <div className="flex items-center gap-3 text-emerald-800">
                      <CheckCircle2 className="w-6 h-6 shrink-0" />
                      <h2 className="font-serif text-2xl font-semibold">
                        Reservation Request Received
                      </h2>
                    </div>
                    <p className="text-sm text-[#5C5450]">
                      Your booking request has been logged as <strong>Pending</strong>{' '}
                      and will be confirmed shortly by our reception desk.
                    </p>
                    <div className="bg-[#FAF7F2] border border-[#E5DDD0] rounded p-4 grid grid-cols-2 gap-y-2 text-sm">
                      <span className="text-[#5C5450]">Booking Reference</span>
                      <span className="font-mono font-semibold text-right text-[#6E1E2B]">
                        {resConfirmed.referenceCode}
                      </span>
                      <span className="text-[#5C5450]">Date & Time</span>
                      <span className="text-right tabular-nums">
                        {resConfirmed.reservationDate} at {resConfirmed.reservationTime}
                      </span>
                      <span className="text-[#5C5450]">Guests</span>
                      <span className="text-right tabular-nums">
                        {resConfirmed.guestCount}
                      </span>
                      <span className="text-[#5C5450]">Status</span>
                      <span className="text-right">
                        <StatusLabel status={resConfirmed.status} />
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResConfirmed(null)}
                      className="px-5 py-2.5 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F]"
                    >
                      Make Another Reservation
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleReservationSubmit}
                    className="bg-white border border-[#E5DDD0] rounded-md p-6 sm:p-8 space-y-5"
                  >
                    <h2 className="font-serif text-2xl font-semibold text-[#231F20]">
                      Guest & Seating Details
                    </h2>

                    <ErrorBanner message={resError} onDismiss={() => setResError(null)} />

                    {resAvailMsg && (
                      <div
                        className={`p-3.5 rounded border text-sm ${
                          resAvailMsg.available
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-amber-50 border-amber-300 text-amber-900'
                        }`}
                      >
                        <p>{resAvailMsg.text}</p>
                        {resAvailMsg.redirectEvent && (
                          <button
                            type="button"
                            onClick={() => navigateTo('events')}
                            className="mt-2 inline-block text-xs font-semibold text-[#6E1E2B] underline"
                          >
                            Switch to Event Booking Enquiry &rarr;
                          </button>
                        )}
                      </div>
                    )}

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={resForm.customerName}
                          onChange={(e) =>
                            setResForm({ ...resForm, customerName: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Contact Number *
                        </label>
                        <input
                          type="tel"
                          required
                          placeholder="+92-300-..."
                          value={resForm.phone}
                          onChange={(e) =>
                            setResForm({ ...resForm, phone: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Date *
                        </label>
                        <input
                          type="date"
                          required
                          min={todayPktDate()}
                          value={resForm.reservationDate}
                          onChange={(e) =>
                            setResForm({ ...resForm, reservationDate: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Preferred Time *
                        </label>
                        <input
                          type="time"
                          required
                          value={resForm.reservationTime}
                          onChange={(e) =>
                            setResForm({ ...resForm, reservationTime: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Guests *
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={50}
                          value={resForm.guestCount}
                          onChange={(e) =>
                            setResForm({
                              ...resForm,
                              guestCount: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          value={resForm.email}
                          onChange={(e) =>
                            setResForm({ ...resForm, email: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#231F20] mb-1">
                          Dining Zone Preference
                        </label>
                        <select
                          value={resForm.zoneId}
                          onChange={(e) =>
                            setResForm({ ...resForm, zoneId: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
                        >
                          <option value="">Any Available Dining Area</option>
                          {diningZones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name} (Up to {z.capacity})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#231F20] mb-1">
                        Seating Preference
                      </label>
                      <input
                        type="text"
                        placeholder="e.g., Window banquette, quiet corner, baby chair"
                        value={resForm.seatingPreference}
                        onChange={(e) =>
                          setResForm({
                            ...resForm,
                            seatingPreference: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#231F20] mb-1">
                        Special Requests / Allergies
                      </label>
                      <textarea
                        rows={3}
                        value={resForm.specialRequests}
                        onChange={(e) =>
                          setResForm({ ...resForm, specialRequests: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={handleCheckAvailability}
                        disabled={resChecking}
                        className="px-4 py-2.5 border border-[#D8CFC0] text-sm font-medium rounded hover:border-[#6E1E2B] disabled:opacity-60"
                      >
                        {resChecking ? 'Checking Slot...' : 'Check Availability'}
                      </button>
                      <button
                        type="submit"
                        disabled={resSubmitting}
                        className="px-6 py-2.5 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F] disabled:opacity-60"
                      >
                        {resSubmitting ? 'Submitting...' : 'Submit Reservation Request'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </section>
        )}

        {/* EVENT BOOKING ENQUIRY PAGE */}
        {page === 'events' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="mb-8">
              <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                Private Functions & Banquets
              </p>
              <h1 className="font-serif text-4xl font-semibold text-[#231F20]">
                Event Booking Enquiry
              </h1>
              <p className="text-sm text-[#5C5450] mt-2 max-w-2xl">
                Plan weddings, corporate conferences, milestone dinners, and private
                celebrations. Eligible event bookings strictly greater than{' '}
                <strong>PKR 100,000</strong> qualify for a <strong>10% discount</strong>.
              </p>
            </div>

            {evtConfirmed ? (
              <div className="bg-white border border-[#E5DDD0] rounded-md p-8 max-w-2xl space-y-5">
                <div className="flex items-center gap-3 text-emerald-800">
                  <Sparkles className="w-6 h-6 shrink-0" />
                  <h2 className="font-serif text-2xl font-semibold">
                    Event Enquiry Submitted
                  </h2>
                </div>
                <p className="text-sm text-[#5C5450]">
                  Our hospitality events desk will review venue availability and prepare
                  your formal itemized quotation in PKR.
                </p>
                <div className="bg-[#FAF7F2] border border-[#E5DDD0] rounded p-4 grid grid-cols-2 gap-y-2 text-sm">
                  <span className="text-[#5C5450]">Enquiry Reference</span>
                  <span className="font-mono font-semibold text-right text-[#6E1E2B]">
                    {evtConfirmed.referenceCode}
                  </span>
                  <span className="text-[#5C5450]">Event Type</span>
                  <span className="text-right capitalize">
                    {evtConfirmed.eventType.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[#5C5450]">Event Date</span>
                  <span className="text-right tabular-nums">{evtConfirmed.eventDate}</span>
                  <span className="text-[#5C5450]">Expected Guests</span>
                  <span className="text-right tabular-nums">
                    {evtConfirmed.guestCount}
                  </span>
                  <span className="text-[#5C5450]">Status</span>
                  <span className="text-right">
                    <StatusLabel status={evtConfirmed.status} />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEvtConfirmed(null)}
                  className="px-5 py-2.5 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F]"
                >
                  Submit Another Enquiry
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleEventSubmit}
                className="bg-white border border-[#E5DDD0] rounded-md p-6 sm:p-8 space-y-6"
              >
                <ErrorBanner message={evtError} onDismiss={() => setEvtError(null)} />

                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Contact Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={evtForm.customerName}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, customerName: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Contact Phone *
                    </label>
                    <input
                      type="tel"
                      required
                      value={evtForm.phone}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, phone: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={evtForm.email}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, email: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Event Type *
                    </label>
                    <select
                      value={evtForm.eventType}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, eventType: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
                    >
                      <option value="wedding">Wedding / Reception</option>
                      <option value="corporate">Corporate Function</option>
                      <option value="private_party">Private Party</option>
                      <option value="other">Other Occasion</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Preferred Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={todayPktDate()}
                      value={evtForm.eventDate}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, eventDate: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Start Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={evtForm.startTime}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, startTime: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Duration (Hours) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={16}
                      value={evtForm.durationHours}
                      onChange={(e) =>
                        setEvtForm({
                          ...evtForm,
                          durationHours: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Expected Guests *
                    </label>
                    <input
                      type="number"
                      required
                      min={5}
                      max={500}
                      value={evtForm.guestCount}
                      onChange={(e) =>
                        setEvtForm({
                          ...evtForm,
                          guestCount: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Preferred Venue / Hall
                    </label>
                    <select
                      value={evtForm.venueId}
                      onChange={(e) =>
                        setEvtForm({ ...evtForm, venueId: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
                    >
                      <option value="">Recommend Based on Guest Count</option>
                      {eventVenues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} (Capacity {v.capacity})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Estimated Budget (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="e.g., 250000"
                      value={evtForm.estimatedBudgetPkr}
                      onChange={(e) =>
                        setEvtForm({
                          ...evtForm,
                          estimatedBudgetPkr: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Catering & Menu Requirements
                    </label>
                    <textarea
                      rows={3}
                      placeholder="e.g., 3-course plated dinner, live Swiss grill station, dessert bar"
                      value={evtForm.cateringRequirements}
                      onChange={(e) =>
                        setEvtForm({
                          ...evtForm,
                          cateringRequirements: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#231F20] mb-1">
                      Package Preference & Additional Services
                    </label>
                    <textarea
                      rows={3}
                      placeholder="e.g., AV projection, floral stage styling, valet reception"
                      value={evtForm.additionalServices}
                      onChange={(e) =>
                        setEvtForm({
                          ...evtForm,
                          additionalServices: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#231F20] mb-1">
                    Special Notes
                  </label>
                  <textarea
                    rows={2}
                    value={evtForm.specialRequests}
                    onChange={(e) =>
                      setEvtForm({ ...evtForm, specialRequests: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded focus:outline-none focus:border-[#6E1E2B]"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={evtSubmitting}
                    className="px-6 py-2.5 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F] disabled:opacity-60"
                  >
                    {evtSubmitting ? 'Submitting Enquiry...' : 'Submit Event Enquiry'}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* POLICIES & FAQS PAGE */}
        {page === 'policies' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
            <div>
              <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A] mb-1">
                Guest Information
              </p>
              <h1 className="font-serif text-4xl font-semibold text-[#231F20]">
                Booking Policies & Frequently Asked Questions
              </h1>
              <p className="text-sm text-[#5C5450] mt-2">
                Operational policies displayed below reflect live business configurations.
                Items awaiting final management ratification are clearly labeled.
              </p>
            </div>

            <div className="bg-white border border-[#E5DDD0] rounded-md divide-y divide-[#E5DDD0]">
              <div className="p-6">
                <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
                  Event Booking Discount Rule (Active)
                </h2>
                <p className="text-sm text-[#5C5450]">
                  Eligible Event Bookings with a qualifying value strictly greater than{' '}
                  <strong>PKR 100,000</strong> automatically receive a{' '}
                  <strong>10% discount</strong>. Bookings equal to or below PKR 100,000,
                  ordinary table reservations, and standard POS dining bills do not
                  receive this automatic discount.
                </p>
              </div>

              <div className="p-6">
                <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
                  Operating Hours & Dining Slot Duration
                </h2>
                <p className="text-sm text-[#5C5450]">
                  Hours:{' '}
                  {overview?.policies.operatingHours
                    ? `${overview.policies.operatingHours.openTime} – ${overview.policies.operatingHours.closeTime} (PKT)`
                    : 'Not yet configured by Restaurant Administration.'}
                  {' · '}
                  Table duration:{' '}
                  {overview?.policies.defaultDurationMins
                    ? `${overview.policies.defaultDurationMins} minutes`
                    : 'Not yet configured by Restaurant Administration.'}
                </p>
              </div>

              <div className="p-6">
                <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
                  Event Deposits & Cancellation Terms
                </h2>
                <p className="text-sm text-[#5C5450]">
                  Deposit Requirement:{' '}
                  {overview?.policies.depositPolicy?.summary ||
                    'Pending Administrator configuration — confirmed individually within each event quotation.'}
                </p>
                <p className="text-sm text-[#5C5450] mt-2">
                  Cancellation & Refund Policy:{' '}
                  {overview?.policies.cancellationPolicy?.summary ||
                    'Pending Administrator configuration — please contact our events desk directly prior to confirming.'}
                </p>
              </div>

              <div className="p-6">
                <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
                  Payment Methods & Data Security
                </h2>
                <p className="text-sm text-[#5C5450]">
                  All billing is conducted in Pakistani Rupees (PKR). We accept cash,
                  in-person card terminal settlement, and bank transfers. No raw card
                  numbers or CVVs are ever stored in our system.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* CONTACT PAGE */}
        {page === 'contact' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="grid md:grid-cols-2 gap-8">
              <div className="bg-white border border-[#E5DDD0] rounded-md p-8 space-y-5">
                <p className="text-xs font-medium tracking-widest uppercase text-[#B8965A]">
                  Hospitality Desk
                </p>
                <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
                  Contact Mövenpick
                </h1>
                <div className="space-y-4 text-sm text-[#5C5450]">
                  <div className="flex items-start gap-3">
                    <MapPin className="w-4 h-4 text-[#6E1E2B] mt-1 shrink-0" />
                    <div>
                      <div className="font-medium text-[#231F20]">Restaurant Property</div>
                      <div>Club Road Hospitality Precinct, Karachi, Pakistan</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Phone className="w-4 h-4 text-[#6E1E2B] mt-1 shrink-0" />
                    <div>
                      <div className="font-medium text-[#231F20]">Reservations & Events</div>
                      <div>+92-21-3563-3333 (Reception & Banquet Desk)</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Clock className="w-4 h-4 text-[#6E1E2B] mt-1 shrink-0" />
                    <div>
                      <div className="font-medium text-[#231F20]">Service Hours (PKT)</div>
                      <div>
                        {overview?.policies.operatingHours
                          ? `${overview.policies.operatingHours.openTime} – ${overview.policies.operatingHours.closeTime}`
                          : 'Awaiting configured operating schedule in Business Settings'}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => navigateTo('reserve')}
                    className="px-4 py-2 bg-[#6E1E2B] text-white text-xs font-medium rounded hover:bg-[#54141F]"
                  >
                    Book a Table
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('events')}
                    className="px-4 py-2 border border-[#D8CFC0] text-xs font-medium rounded hover:border-[#6E1E2B]"
                  >
                    Event Enquiry
                  </button>
                </div>
              </div>

              <div className="bg-white border border-[#E5DDD0] rounded-md p-8 space-y-4">
                <h2 className="font-serif text-2xl font-semibold text-[#231F20]">
                  Available Spaces
                </h2>
                <div className="space-y-3">
                  {(overview?.zones ?? []).map((z) => (
                    <div
                      key={z.id}
                      className="pb-3 border-b border-[#EFE8DC] last:border-b-0 flex items-center justify-between text-sm"
                    >
                      <div>
                        <div className="font-medium text-[#231F20]">{z.name}</div>
                        <div className="text-xs text-[#5C5450]">
                          {z.zoneType.replace(/_/g, ' ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-[#5C5450] tabular-nums">
                        <Users className="w-3.5 h-3.5" />
                        {z.capacity} guests
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-[#E5DDD0] bg-[#EFE8DC]/70 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#5C5450]">
          <div className="flex items-center gap-3">
            <span className="font-serif text-base font-semibold text-[#6E1E2B]">
              Mövenpick
            </span>
            <span>·</span>
            <span>All prices in PKR · Asia/Karachi (PKT)</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => navigateTo('menu')}
              className="hover:text-[#231F20]"
            >
              Menu
            </button>
            <button
              type="button"
              onClick={() => navigateTo('reserve')}
              className="hover:text-[#231F20]"
            >
              Reservations
            </button>
            <button
              type="button"
              onClick={() => navigateTo('events')}
              className="hover:text-[#231F20]"
            >
              Events
            </button>
            <button
              type="button"
              onClick={onOpenStaffPortal}
              className="font-medium text-[#6E1E2B] hover:underline"
            >
              Staff Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
