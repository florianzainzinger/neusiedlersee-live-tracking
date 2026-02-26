import { useEffect, useState, useRef, useMemo } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Inter } from 'next/font/google';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { useTrackpoints } from '../hooks/useTrackpoints';
import { useChallenge } from '../hooks/useChallenge';
import { useChallengeStats } from '../hooks/useChallengeStats';
import { usePhotos } from '../hooks/usePhotos';
import { challengeConfig } from '../lib/challengeConfig';
import { formatTime, getRelativeTimeString } from '../lib/geo';
import { formatLastUpdate, toDateSafe } from '../lib/time';
import Countdown from '../components/Countdown';

// Dynamically import client-only layout components (prevents SSR hydration issues with maps)
const BlurMapBackground = dynamic(() => import('../components/BlurMapBackground'), { ssr: false });
const SkyScene = dynamic(() => import('../components/SkyScene'), { ssr: false });

const inter = Inter({ subsets: ['latin'] });

const TEAM_MEMBERS = [
  { name: 'Florian', role: 'Teamleader & GPS-Tracker', initials: 'FL', color: '#059669' },
  { name: 'Michael', role: 'Ausdauerspezialist', initials: 'MI', color: '#3b82f6' },
  { name: 'Thomas', role: 'Streckenkenner', initials: 'TH', color: '#8b5cf6' },
  { name: 'Stefan', role: 'Motivationscoach', initials: 'ST', color: '#f59e0b' },
  { name: 'Lukas', role: 'Versorgungsexperte', initials: 'LU', color: '#ec4899' },
  { name: 'David', role: 'Fotograf & Chronist', initials: 'DA', color: '#14b8a6' },
];

/** Procedural hiking trail path — smooth Catmull-Rom spline like a Strava route */
function TrailDivider() {
  const trail = useMemo(() => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 16807 + 0) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const W = 1100, H = 70, midY = H / 2;
    const numPts = 45;
    const pts: { x: number; y: number }[] = [];

    let prevY = midY;
    for (let i = 0; i <= numPts; i++) {
      const t = i / numPts;
      const x = t * W;

      if (i === 0) {
        pts.push({ x, y: midY });
        continue;
      }

      // Random step with momentum toward center
      const maxStep = 5 + rand() * 14;
      const dir = rand() > 0.5 ? 1 : -1;
      const pull = (midY - prevY) * rand() * 0.35;
      let y = prevY + dir * maxStep + pull;

      // Occasional switchback
      if (rand() > 0.82) {
        y = prevY + (midY - prevY) * (0.6 + rand() * 0.6);
      }

      y = Math.max(10, Math.min(H - 10, y));
      pts.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
      prevY = y;
    }

    // Catmull-Rom spline → cubic bezier for smooth rounded curves
    const tension = 0.3;
    let d = `M${pts[0].x},${pts[0].y}`;

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];

      // Control points derived from tangent between neighbors
      const cp1x = p1.x + (p2.x - p0.x) * tension;
      const cp1y = p1.y + (p2.y - p0.y) * tension;
      const cp2x = p2.x - (p3.x - p1.x) * tension;
      const cp2y = p2.y - (p3.y - p1.y) * tension;

      d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }

    return { d, startY: pts[0].y, endY: pts[pts.length - 1].y };
  }, []);

  return (
    <div style={{
      maxWidth: '1100px', margin: '1.5rem auto', padding: '0 1rem',
      opacity: 0, animation: 'fadeIn 1s ease 0.6s both',
    }}>
      <svg viewBox="0 0 1100 70" width="100%" height="70" preserveAspectRatio="none" style={{ display: 'block' }}>
        {/* Trail glow shadow */}
        <path d={trail.d} fill="none" stroke="var(--accent-glow)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        {/* Main trail line */}
        <path d={trail.d} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
        {/* Start marker */}
        <circle cx="0" cy={trail.startY} r="4.5" fill="var(--accent)" stroke="var(--accent-light)" strokeWidth="2" />
        {/* End marker */}
        <circle cx="1100" cy={trail.endY} r="4.5" fill="var(--accent)" stroke="var(--accent-light)" strokeWidth="2" />
      </svg>
    </div>
  );
}

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const { location, locationHistory, loading, error, isOffline } = useLiveLocation('live');
  const { trackpoints, loading: trackpointsLoading } = useTrackpoints();
  const { challenge, loading: challengeLoading } = useChallenge();
  const [now, setNow] = useState<number | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted || challenge.done || challenge.aborted) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [mounted, challenge.done, challenge.aborted]);

  const {
    distanceKm, remainingKm, avgSpeedKmh, paceString, elapsedMs, etaString, trackpointKmSeries
  } = useChallengeStats(challenge, location, trackpoints, now);

  const { photos } = usePhotos(trackpointKmSeries);

  const lastPaceUpdateRef = useRef(0);
  const lastEtaUpdateRef = useRef(0);
  const displayPaceRef = useRef(paceString);
  const displaySpeedRef = useRef(avgSpeedKmh);
  const displayEtaRef = useRef(etaString);

  const isAborted = challenge.aborted;
  const isSuccess = challenge.done && !isAborted;
  const isFinalState = challenge.done || challenge.aborted;
  const goldGradient = { background: 'linear-gradient(90deg, #1a7a4a, #2d9e6a)', WebkitBackgroundClip: 'text' as const, WebkitTextFillColor: 'transparent' as const };
  const statColor = isSuccess ? goldGradient : (isAborted ? { color: '#dc2626' } : { color: 'var(--text-primary)' });

  const nowTime = now || Date.now();

  const needsImmediatePace = displayPaceRef.current === "—" && paceString !== "—";
  if (nowTime - lastPaceUpdateRef.current >= 5000 || needsImmediatePace) {
    lastPaceUpdateRef.current = nowTime;
    displayPaceRef.current = paceString;
    displaySpeedRef.current = avgSpeedKmh;
  }

  const isPlaceholderEta = (str: string) => str.includes("wird berechnet") || str.includes("Warte") || str.includes("ersten Metern");
  const needsImmediateEta = isPlaceholderEta(displayEtaRef.current) && !isPlaceholderEta(etaString);
  if (nowTime - lastEtaUpdateRef.current >= 30000 || needsImmediateEta) {
    lastEtaUpdateRef.current = nowTime;
    displayEtaRef.current = etaString;
  }

  const displayPace = displayPaceRef.current;
  const displaySpeed = displaySpeedRef.current;
  const displayEta = displayEtaRef.current;

  useEffect(() => {
    if (challenge.done && !challenge.aborted && typeof window !== 'undefined') {
      import('js-confetti').then((module) => {
        const JSConfetti = module.default;
        const jsConfetti = new JSConfetti();
        jsConfetti.addConfetti({
          confettiColors: ['#2d9e6a', '#1a7a4a', '#34d399', '#059669', '#ffffff'],
          confettiNumber: 150,
        });
      });
    }
  }, [challenge.done, challenge.aborted]);

  if (!mounted) return null;

  const progressPercent = Math.min(100, (distanceKm / challengeConfig.plannedDistanceKm) * 100);
  const isDebug = mounted && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get("debug") === "1";

  return (
    <div className={inter.className} style={{
      minHeight: '100vh',
      position: 'relative',
      color: 'var(--text-primary)',
      fontFamily: 'Inter, sans-serif',
      ...(isDebug ? { outline: '3px solid green' } : {})
    }}>
      <Head>
        <title>{challengeConfig.challengeTitle}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </Head>

      {/* ═══ ATMOSPHERIC LAYERS ═══ */}
      <BlurMapBackground debug={isDebug} />
      <SkyScene />

      {/* ═══ MAIN CONTENT ═══ */}
      {/* z-index: 3 (highest layer for interaction) */}
      <div style={{ position: 'relative', zIndex: 3, ...(isDebug ? { outline: '3px solid yellow', background: 'rgba(255,255,0,0.05)' } : {}) }}>

        {/* Debug Stats */}
        {isDebug && (
          <div style={{ position: 'fixed', bottom: 10, left: 10, zIndex: 9999, background: 'rgba(0,0,0,0.85)', padding: '10px', borderRadius: '8px', fontSize: '10px', fontFamily: 'monospace', maxWidth: '300px', color: '#fff' }}>
            <div style={{ color: '#d4a650', marginBottom: 4 }}>RUNTIME DEBUG</div>
            <div>Trackpoints: {trackpoints.length}</div>
            <div>Dist: {distanceKm.toFixed(3)} km</div>
            {photos.length > 0 && (
              <div style={{ marginTop: '5px', borderTop: '1px solid #333', paddingTop: '5px' }}>
                Photo 0: ID: {photos[0].id} | tsMs: {photos[0].timestamp} | km: {photos[0].kmMarkerText}
              </div>
            )}
          </div>
        )}

        {/* ═══ HERO ═══ */}
        <header style={{ padding: '5rem 2rem 3.5rem', textAlign: 'center' }}>
          <div style={{ maxWidth: '800px', margin: '0 auto', animation: 'fadeInUp 0.8s ease-out' }}>

            {/* Abort Banner */}
            {challenge.aborted && (
              <div style={{ background: 'rgba(220,38,38,0.12)', border: '1px solid rgba(220,38,38,0.2)', padding: '1rem', borderRadius: '1rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'flex-start', gap: '1rem', textAlign: 'left', backdropFilter: 'blur(12px)' }}>
                <div style={{ color: '#dc2626', marginTop: '2px' }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                </div>
                <div>
                  <h3 style={{ margin: 0, color: '#dc2626', fontSize: '1rem', fontWeight: '600' }}>Challenge abgebrochen</h3>
                  <p style={{ margin: 0, color: '#f87171', fontSize: '0.875rem' }}>Es ist kein Teilnehmer mehr auf der Strecke.</p>
                </div>
              </div>
            )}

            {/* Status Badge */}
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              background: 'var(--badge-bg)', padding: '6px 18px',
              border: '1px solid var(--badge-border)',
              marginBottom: '2rem', borderRadius: '9999px',
              backdropFilter: 'blur(16px)',
              boxShadow: '0 2px 12px rgba(0,0,0,0.12)'
            }}>
              {challenge.aborted ? (
                <><div style={{ width: 8, height: 8, borderRadius: '50%', background: '#dc2626' }} /><span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#dc2626', letterSpacing: '0.1em' }}>ABGEBROCHEN</span></>
              ) : challenge.done ? (
                <><div style={{ width: 8, height: 8, borderRadius: '50%', background: '#2d9e6a' }} /><span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#2d9e6a', letterSpacing: '0.1em' }}>GESCHAFFT</span></>
              ) : challenge.started ? (
                <><div style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', boxShadow: '0 0 10px #10b981', animation: 'pulse 2s infinite' }} /><span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#10b981', letterSpacing: '0.1em' }}>LIVE</span></>
              ) : (
                <><div style={{ width: 8, height: 8, borderRadius: '50%', background: '#2d9e6a' }} /><span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#2d9e6a', letterSpacing: '0.1em' }}>STARTING SOON</span></>
              )}
            </div>

            <h1 style={{
              fontSize: 'clamp(2.25rem, 5vw, 3.5rem)',
              fontWeight: '800', margin: '0 0 1rem',
              letterSpacing: '-0.03em', lineHeight: 1.1,
              color: 'var(--hero-text)',
              textShadow: 'var(--hero-text-shadow)'
            }}>
              {challengeConfig.challengeTitle}
            </h1>
            <p style={{
              fontSize: '1.15rem', color: 'var(--hero-subtitle)',
              margin: '0 0 2.5rem', lineHeight: '1.7', fontWeight: 400,
              maxWidth: '550px', marginLeft: 'auto', marginRight: 'auto',
              textShadow: '0 1px 12px rgba(0,0,0,0.2)'
            }}>
              {challengeConfig.challengeSubtitle}
            </p>

            <Countdown />

            {/* Golden CTA */}
            <Link href="/live" style={{ textDecoration: 'none' }}>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.75rem',
                background: 'linear-gradient(135deg, #2d9e6a 0%, #1a7a4a 100%)',
                color: 'white', padding: '1.15rem 2.5rem',
                borderRadius: '9999px', fontSize: '1.1rem', fontWeight: '700',
                boxShadow: '0 8px 24px rgba(45, 158, 106, 0.3), 0 2px 8px rgba(0,0,0,0.1)',
                cursor: 'pointer', transition: 'all 0.3s ease-out',
                letterSpacing: '0.01em'
              }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"></polygon></svg>
                Live Map
              </div>
            </Link>
          </div>
        </header>

        {/* ═══ HIKING TRAIL DIVIDER ═══ */}
        <TrailDivider />

        {/* ═══ CONTENT ═══ */}
        <main style={{ maxWidth: '1100px', margin: '0 auto', padding: '0 1rem 4rem' }}>

          {/* Progress */}
          {(challenge.started || isFinalState) && (
            <div className="glass-card" style={{ padding: '2rem', marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', alignItems: 'flex-end' }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 600, marginBottom: '0.5rem' }}>Fortschritt</div>
                  <div style={{ fontSize: '2.5rem', fontWeight: 800, ...statColor, lineHeight: 1 }}>{distanceKm.toFixed(1)} <span style={{ fontSize: '1.25rem', color: 'var(--text-muted)' }}>km</span></div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 600, marginBottom: '0.5rem' }}>Ziel</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--text-secondary)', lineHeight: 1 }}>{challengeConfig.plannedDistanceKm} km</div>
                </div>
              </div>
              <div style={{ height: '6px', background: 'var(--card-inner-bg)', overflow: 'hidden', position: 'relative', borderRadius: '9999px' }}>
                <div
                  className={(challenge.started && !challenge.done && !challenge.aborted) ? "shimmerWalk" : ""}
                  style={{
                    position: 'absolute', top: 0, left: 0, height: '100%',
                    width: `${progressPercent}%`,
                    background: isSuccess ? 'linear-gradient(90deg, #1a7a4a, #2d9e6a)' : (challenge.aborted ? '#dc2626' : 'linear-gradient(90deg, #059669, #34d399)'),
                    transition: 'width 1s ease-out',
                    borderRadius: '9999px'
                  }} />
              </div>
            </div>
          )}

          {/* Stats Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>

            {/* Elapsed Time */}
            <div className="glass-card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.12em' }}>Dauer</div>
                <div style={{ color: 'var(--accent)', opacity: 0.6 }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg></div>
              </div>
              <div style={{ fontSize: '2rem', fontWeight: '700', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                {challenge.started ? formatTime(elapsedMs) : '00h 00m 00s'}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
                {challenge.started ? 'Seit Start' : 'Warte auf Start'}
              </div>
            </div>

            {/* Pace */}
            <div className="glass-card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.12em' }}>Ø Pace</div>
                <div style={{ color: 'var(--accent)', opacity: 0.6 }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></div>
              </div>
              <div style={{ fontSize: '2rem', fontWeight: '700', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{displayPace}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
                <span style={{ background: 'var(--card-inner-bg)', padding: '2px 8px', borderRadius: '4px', border: '1px solid var(--card-inner-border)' }}>Ø {displaySpeed.toFixed(1)} km/h</span>
              </div>
            </div>

            {/* ETA */}
            <div className="glass-card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.12em' }}>Zielzeit (ETA)</div>
                <div style={{ color: 'var(--accent)', opacity: 0.6 }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg></div>
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: '600', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.4 }}>{displayEta}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>Noch {remainingKm.toFixed(1)} km</div>
            </div>

            {/* Team — clickable */}
            <div className="glass-card interactive-card" onClick={() => setTeamModalOpen(true)} style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
              <div style={{ color: 'var(--accent)', opacity: 0.6, marginBottom: '0.5rem' }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
              </div>
              {/* Avatar stack */}
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.5rem' }}>
                {TEAM_MEMBERS.slice(0, 4).map((m, i) => (
                  <div key={m.name} style={{ width: 28, height: 28, borderRadius: '50%', background: m.color, border: '2px solid var(--card-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.6rem', fontWeight: 700, color: 'white', marginLeft: i === 0 ? 0 : -8, zIndex: 4 - i, position: 'relative', boxShadow: '0 2px 6px rgba(0,0,0,0.2)' }}>
                    {m.initials[0]}
                  </div>
                ))}
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--card-inner-bg)', border: '2px solid var(--card-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.55rem', fontWeight: 700, color: 'var(--text-muted)', marginLeft: -8, position: 'relative' }}>
                  +{TEAM_MEMBERS.length - 4}
                </div>
              </div>
              <div style={{ fontSize: '2rem', fontWeight: '800', color: 'var(--text-primary)', lineHeight: 1 }}>
                {challenge.participants} <span style={{ fontSize: '1.25rem', color: 'var(--text-muted)', fontWeight: 500 }}>/ 6</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '0.5rem' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.12em' }}>Team</div>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text-muted)', opacity: 0.6 }}><polyline points="6 9 12 15 18 9"></polyline></svg>
              </div>
            </div>

          </div>

          {/* Photo Diary */}
          <div style={{ marginTop: '4rem' }}>
            <h2 style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--section-label)', letterSpacing: '0.15em', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem', textTransform: 'uppercase', textShadow: '0 1px 8px rgba(0,0,0,0.15)' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
              Tagebuch
            </h2>

            {photos.length === 0 ? (
              <div className="glass-card" style={{ padding: '3rem 2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 1rem', opacity: 0.3 }}><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                <div style={{ fontSize: '0.875rem' }}>Noch keine Fotos vorhanden</div>
              </div>
            ) : (
              <div style={{ display: 'columns' as any, columns: '320px 3', gap: '1.5rem' }}>
                {photos.map((photo, index) => {
                  const photoDate = new Date(photo.timestamp);
                  const timeStr = `${photoDate.getHours().toString().padStart(2, '0')}:${photoDate.getMinutes().toString().padStart(2, '0')}`;
                  return (
                    <div key={photo.id} style={{
                      position: 'relative', borderRadius: '1rem', overflow: 'hidden',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)', background: 'var(--card-bg)',
                      border: '1px solid var(--card-border)', transition: 'all 0.3s ease',
                      cursor: 'pointer', breakInside: 'avoid' as any, marginBottom: '1.5rem',
                      animation: `photoFadeIn 0.6s ease ${index * 0.1}s both`
                    }} className="photo-card" onClick={() => setSelectedPhoto(photo.url)}>
                      <img src={photo.url} alt="Challenge Photo" loading="lazy"
                        style={{ width: '100%', display: 'block', objectFit: 'contain', maxHeight: '60vh', transition: 'transform 0.4s ease' }} />
                      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, display: 'flex', justifyContent: 'space-between', padding: '8px 10px', pointerEvents: 'none' }}>
                        <div style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(6px)', color: 'white', fontSize: '0.7rem', fontWeight: 600, padding: '3px 7px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                          {timeStr}
                        </div>
                        <div style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(6px)', color: 'white', fontSize: '0.7rem', fontWeight: 600, padding: '3px 7px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
                          {photo.kmMarkerText !== "—" ? `${photo.kmMarkerText} km` : "— km"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Photo Modal */}
          {selectedPhoto && (
            <div onClick={() => setSelectedPhoto(null)} style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(0, 0, 0, 0.9)', zIndex: 9999,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'zoom-out', animation: 'modalFadeIn 0.3s ease'
            }}>
              <button onClick={(e) => { e.stopPropagation(); setSelectedPhoto(null); }}
                style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', fontSize: '1.5rem', width: '48px', height: '48px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(8px)' }}>✕</button>
              <img src={selectedPhoto} alt="Fullscreen Photo" style={{ maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: '0.5rem', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }} />
            </div>
          )}

          {/* Team Modal */}
          {teamModalOpen && (
            <div onClick={() => setTeamModalOpen(false)} style={{
              position: 'fixed', inset: 0,
              background: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(12px)',
              zIndex: 9998, display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '1rem', animation: 'modalFadeIn 0.25s ease'
            }}>
              <div onClick={e => e.stopPropagation()} className="glass-card" style={{
                borderRadius: '1.5rem',
                padding: '2rem', maxWidth: '500px', width: '100%',
                boxShadow: '0 24px 64px rgba(0,0,0,0.3)',
                animation: 'fadeInUp 0.3s ease'
              }}>
                {/* Modal Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                  <div>
                    <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '0.25rem' }}>Neusiedlersee Challenge</div>
                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)' }}>Das Team</h3>
                  </div>
                  <button onClick={() => setTeamModalOpen(false)} style={{
                    background: 'var(--card-inner-bg)', border: '1px solid var(--card-inner-border)', cursor: 'pointer',
                    color: 'var(--text-muted)', width: '32px', height: '32px',
                    borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '1rem', transition: 'all 0.2s'
                  }}>✕</button>
                </div>

                {/* Team Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  {TEAM_MEMBERS.map((member) => (
                    <div key={member.name} className="team-member-card" style={{
                      display: 'flex', gap: '0.75rem', alignItems: 'center',
                      padding: '0.875rem', borderRadius: '0.875rem',
                      background: 'var(--card-inner-bg)', border: '1px solid var(--card-inner-border)',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                    }}>
                      <div style={{
                        width: '42px', height: '42px', borderRadius: '50%',
                        background: `linear-gradient(135deg, ${member.color}, ${member.color}cc)`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '0.8rem', fontWeight: 800, color: 'white', flexShrink: 0,
                        boxShadow: `0 4px 12px ${member.color}40`
                      }}>
                        {member.initials}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{member.name}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '1px', lineHeight: 1.3 }}>{member.role}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Footer */}
                <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--card-inner-border)', textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {challenge.participants} von 6 Teilnehmern aktiv
                </div>
              </div>
            </div>
          )}

        </main>
      </div>
    </div>
  );
}
