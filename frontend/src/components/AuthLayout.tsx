import type { ReactNode } from 'react';
import { BulbStrip } from './BrandMark';
import { Icon, type IconName } from './Icon';

const POINTS: { icon: IconName; text: string }[] = [
  { icon: 'search', text: 'Concerts, conferences, sports and theatre in one place' },
  { icon: 'ticket', text: 'Book up to 10 seats at a time, confirmed instantly' },
  { icon: 'clock', text: 'Changed your plans? Cancel up to 24 hours before the show' },
];

/** Split screen for login/register: a "marquee" brand panel beside the form card. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl items-stretch gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:py-16">
      <div className="relative hidden overflow-hidden rounded-[24px] bg-[#1F1B18] p-10 text-[#FAF7F2] lg:flex lg:flex-col">
        <BulbStrip className="absolute inset-x-6 top-5" />
        <BulbStrip className="absolute inset-x-6 bottom-5" />
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-24 size-80 rounded-full bg-[radial-gradient(circle,rgba(232,96,63,0.35),transparent_65%)]"
        />
        <p className="mt-6 text-xs font-semibold tracking-[0.2em] text-[#F28B6E] uppercase">
          Now booking
        </p>
        <p className="mt-4 font-display text-[2.9rem] leading-[1.05] font-semibold tracking-tight">
          Your next night out starts here.
        </p>
        <ul className="mt-10 space-y-5">
          {POINTS.map(({ icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-[1.02rem] text-[#E9E1D7]">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#F28B6E]">
                <Icon name={icon} className="size-[1.1rem]" />
              </span>
              <span className="pt-1.5">{text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-auto pt-12 text-sm text-[#B4A99D]">
          Unpaid reservations: your seats are held for you, no card needed.
        </p>
      </div>

      <div className="flex w-full max-w-md items-center justify-self-center">
        <div className="w-full rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
          {children}
        </div>
      </div>
    </div>
  );
}
