import React, { useState, useEffect } from 'react';

// Target date: May 2nd, 2026, at 06:00 (Europe/Vienna Time -> +02:00)
const TARGET_DATE = new Date("2026-05-02T06:00:00+02:00").getTime();

export default function Countdown() {
    const [now, setNow] = useState<number | null>(null);

    useEffect(() => {
        setNow(Date.now());
        const interval = setInterval(() => {
            setNow(Date.now());
        }, 1000);
        return () => clearInterval(interval);
    }, []);

    if (now === null) return null; // Avoid hydration mismatch on first render

    const diff = TARGET_DATE - now;

    if (diff <= 0) {
        return (
            <div style={{
                margin: '2rem auto',
                padding: '1rem 2rem',
                background: 'linear-gradient(135deg, rgba(16,185,129,0.1) 0%, rgba(13,148,136,0.1) 100%)',
                border: '1px solid rgba(16,185,129,0.3)',
                borderRadius: '1rem',
                display: 'inline-block',
                boxShadow: '0 0 20px rgba(16,185,129,0.2)'
            }}>
                <span style={{ fontSize: '1.25rem', fontWeight: 600, color: '#10b981', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                    Die Challenge läuft jetzt!
                </span>
            </div>
        );
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((diff / 1000 / 60) % 60);
    const seconds = Math.floor((diff / 1000) % 60);

    const TimeBlock = ({ value, label }: { value: number; label: string }) => (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.05)',
            borderRadius: '0.75rem',
            padding: '1rem',
            minWidth: '60px',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)'
        }}>
            <span style={{
                fontSize: '2rem',
                fontWeight: 800,
                color: '#f8fafc',
                textShadow: '0 0 10px rgba(255,255,255,0.3)',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1
            }}>
                {value.toString().padStart(2, '0')}
            </span>
            <span style={{ fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: '0.35rem', fontWeight: 600, lineHeight: 1 }}>
                {label}
            </span>
        </div>
    );

    return (
        <div style={{
            margin: '2rem auto 3rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1.25rem'
        }}>
            <div style={{ fontSize: '0.875rem', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 600 }}>
                Start in
            </div>

            <div className="countdown-glow-container" style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                flexWrap: 'nowrap',
                whiteSpace: 'nowrap',
                padding: '0.5rem',
                borderRadius: '1rem'
            }}>
                <TimeBlock value={days} label="Tage" />
                <TimeBlock value={hours} label="Std" />
                <TimeBlock value={minutes} label="Min" />
                <TimeBlock value={seconds} label="Sek" />
            </div>

            {/* Inlines styles for the pulsing background glow */}
            <style dangerouslySetInnerHTML={{
                __html: `
                .countdown-glow-container {
                    animation: pulseVioletGlow 3s infinite alternate ease-in-out;
                }
                @keyframes pulseVioletGlow {
                    0% { box-shadow: 0 0 15px rgba(139, 92, 246, 0.1); background: rgba(139, 92, 246, 0.02); border: 1px solid rgba(139, 92, 246, 0.05); }
                    100% { box-shadow: 0 0 30px rgba(139, 92, 246, 0.3); background: rgba(139, 92, 246, 0.08); border: 1px solid rgba(139, 92, 246, 0.15); }
                }
                `
            }} />
        </div>
    );
}
