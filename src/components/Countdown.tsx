import React, { useState, useEffect } from 'react';
import { challengeConfig } from '../lib/challengeConfig';

const TARGET_DATE = new Date(challengeConfig.challengeStartISO).getTime();

export default function Countdown() {
    const [now, setNow] = useState<number | null>(null);

    useEffect(() => {
        setNow(Date.now());
        const interval = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, []);

    if (now === null) return null;

    const diff = TARGET_DATE - now;

    if (diff <= 0) {
        return (
            <div style={{
                margin: '2rem auto',
                padding: '1rem 2rem',
                background: 'rgba(5, 150, 105, 0.15)',
                border: '1px solid rgba(5, 150, 105, 0.25)',
                borderRadius: '1rem',
                display: 'inline-block',
                backdropFilter: 'blur(12px)'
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
            background: 'var(--card-bg)',
            border: '1px solid var(--card-border)',
            borderRadius: '0.75rem',
            padding: '1rem',
            minWidth: '64px',
            backdropFilter: 'blur(16px)',
            boxShadow: 'var(--card-shadow)',
        }}>
            <span style={{
                fontSize: '2.25rem',
                fontWeight: 800,
                color: 'var(--card-text)',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1
            }}>
                {value.toString().padStart(2, '0')}
            </span>
            <span style={{
                fontSize: '0.65rem',
                color: 'var(--card-text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.15em',
                marginTop: '0.4rem',
                fontWeight: 600,
                lineHeight: 1
            }}>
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
            gap: '1rem'
        }}>
            <div style={{
                fontSize: '0.7rem',
                color: 'var(--hero-subtitle)',
                textTransform: 'uppercase',
                letterSpacing: '0.2em',
                fontWeight: 600,
                textShadow: '0 1px 8px rgba(0,0,0,0.2)'
            }}>
                Start in
            </div>

            <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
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
        </div>
    );
}
