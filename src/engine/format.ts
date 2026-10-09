// Formatting for text the engine writes (news, logs, event bodies). Money is $K.

/** Millions with one decimal: 12500 → "$12.5M". */
export const fmtM = (k: number) => `$${(k / 1000).toFixed(1)}M`;

/** Millions from $1M up (either sign), else whole thousands: 950 → "$950K". */
export const fmtMoney = (k: number) => (Math.abs(k) >= 1000 ? fmtM(k) : `$${Math.round(k)}K`);
