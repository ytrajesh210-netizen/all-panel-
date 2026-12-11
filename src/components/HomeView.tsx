import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Coins,
  Copy,
  HardDrive,
  Ruler,
  Scale,
  Thermometer,
  Clock,
} from 'lucide-react';

type ConverterCategory = 'currency' | 'length' | 'weight' | 'temperature' | 'data' | 'time';

interface UnitOption {
  code: string;
  label: string;
  factor?: number; // Relative to base unit
}

const CATEGORIES: Array<{
  id: ConverterCategory;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'currency', label: 'Currency', Icon: Coins },
  { id: 'length', label: 'Length', Icon: Ruler },
  { id: 'weight', label: 'Weight', Icon: Scale },
  { id: 'temperature', label: 'Temp', Icon: Thermometer },
  { id: 'data', label: 'Data', Icon: HardDrive },
  { id: 'time', label: 'Time', Icon: Clock },
];

// Fallback rates relative to 1 USD (updated live from open.er-api.com when online)
const DEFAULT_USD_RATES: Record<string, number> = {
  USD: 1,
  INR: 85.4,
  EUR: 0.92,
  GBP: 0.79,
  AED: 3.67,
  JPY: 152.3,
  CAD: 1.41,
  AUD: 1.54,
  SGD: 1.34,
  SAR: 3.75,
};

const CURRENCY_UNITS: UnitOption[] = [
  { code: 'USD', label: 'US Dollar ($)' },
  { code: 'INR', label: 'Indian Rupee (₹)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'GBP', label: 'British Pound (£)' },
  { code: 'AED', label: 'UAE Dirham' },
  { code: 'SAR', label: 'Saudi Riyal' },
  { code: 'JPY', label: 'Japanese Yen (¥)' },
  { code: 'CAD', label: 'Canadian Dollar' },
  { code: 'AUD', label: 'Australian Dollar' },
  { code: 'SGD', label: 'Singapore Dollar' },
];

const STATIC_UNITS: Record<Exclude<ConverterCategory, 'currency' | 'temperature'>, UnitOption[]> = {
  length: [
    { code: 'm', label: 'Meters (m)', factor: 1 },
    { code: 'km', label: 'Kilometers (km)', factor: 1000 },
    { code: 'cm', label: 'Centimeters (cm)', factor: 0.01 },
    { code: 'mm', label: 'Millimeters (mm)', factor: 0.001 },
    { code: 'mi', label: 'Miles (mi)', factor: 1609.344 },
    { code: 'yd', label: 'Yards (yd)', factor: 0.9144 },
    { code: 'ft', label: 'Feet (ft)', factor: 0.3048 },
    { code: 'in', label: 'Inches (in)', factor: 0.0254 },
  ],
  weight: [
    { code: 'kg', label: 'Kilograms (kg)', factor: 1 },
    { code: 'g', label: 'Grams (g)', factor: 0.001 },
    { code: 'mg', label: 'Milligrams (mg)', factor: 0.000001 },
    { code: 'lb', label: 'Pounds (lb)', factor: 0.45359237 },
    { code: 'oz', label: 'Ounces (oz)', factor: 0.0283495231 },
    { code: 't', label: 'Metric Tons (t)', factor: 1000 },
  ],
  data: [
    { code: 'B', label: 'Bytes (B)', factor: 1 },
    { code: 'KB', label: 'Kilobytes (KB)', factor: 1024 },
    { code: 'MB', label: 'Megabytes (MB)', factor: 1024 ** 2 },
    { code: 'GB', label: 'Gigabytes (GB)', factor: 1024 ** 3 },
    { code: 'TB', label: 'Terabytes (TB)', factor: 1024 ** 4 },
  ],
  time: [
    { code: 'sec', label: 'Seconds (s)', factor: 1 },
    { code: 'min', label: 'Minutes (min)', factor: 60 },
    { code: 'hr', label: 'Hours (hr)', factor: 3600 },
    { code: 'day', label: 'Days', factor: 86400 },
    { code: 'wk', label: 'Weeks', factor: 604800 },
  ],
};

const TEMP_UNITS: UnitOption[] = [
  { code: 'C', label: 'Celsius (°C)' },
  { code: 'F', label: 'Fahrenheit (°F)' },
  { code: 'K', label: 'Kelvin (K)' },
];

const DEFAULT_PAIR: Record<ConverterCategory, [string, string]> = {
  currency: ['USD', 'INR'],
  length: ['km', 'mi'],
  weight: ['kg', 'lb'],
  temperature: ['C', 'F'],
  data: ['GB', 'MB'],
  time: ['hr', 'min'],
};

const RATES_CACHE_KEY = 'mexi_currency_rates_v1';

function convertTemperature(value: number, from: string, to: string): number {
  if (from === to) return value;
  let celsius = value;
  if (from === 'F') celsius = ((value - 32) * 5) / 9;
  else if (from === 'K') celsius = value - 273.15;

  if (to === 'C') return celsius;
  if (to === 'F') return (celsius * 9) / 5 + 32;
  return celsius + 273.15;
}

function formatConvertedNumber(num: number): string {
  if (!Number.isFinite(num)) return '0';
  if (num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1e9 || (abs > 0 && abs < 1e-6)) {
    return num.toExponential(4);
  }
  const decimals = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return Number(num.toFixed(decimals)).toLocaleString(undefined, {
    maximumFractionDigits: decimals,
  });
}

export const HomeView: React.FC = () => {
  const [category, setCategory] = useState<ConverterCategory>('currency');
  const [fromUnit, setFromUnit] = useState<string>('USD');
  const [toUnit, setToUnit] = useState<string>('INR');
  const [inputValue, setInputValue] = useState<string>('1');
  const [copied, setCopied] = useState(false);
  const [currencyRates, setCurrencyRates] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(RATES_CACHE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, number>;
        if (parsed && typeof parsed.INR === 'number') {
          return { ...DEFAULT_USD_RATES, ...parsed };
        }
      }
    } catch {
      // Ignore invalid cache
    }
    return DEFAULT_USD_RATES;
  });

  useEffect(() => {
    let active = true;
    fetch('https://open.er-api.com/v6/latest/USD')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rates?: Record<string, number> } | null) => {
        if (!active || !data?.rates) return;
        const merged = { ...DEFAULT_USD_RATES, ...data.rates };
        setCurrencyRates(merged);
        try {
          localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {
        // Keep cached/default rates when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const units = useMemo<UnitOption[]>(() => {
    if (category === 'currency') return CURRENCY_UNITS;
    if (category === 'temperature') return TEMP_UNITS;
    return STATIC_UNITS[category];
  }, [category]);

  const handleSelectCategory = (next: ConverterCategory) => {
    setCategory(next);
    const [defFrom, defTo] = DEFAULT_PAIR[next];
    setFromUnit(defFrom);
    setToUnit(defTo);
  };

  const convertValue = (val: number, from: string, to: string): number => {
    if (!Number.isFinite(val)) return 0;
    if (category === 'temperature') {
      return convertTemperature(val, from, to);
    }
    if (category === 'currency') {
      const fromRate = currencyRates[from] || 1;
      const toRate = currencyRates[to] || 1;
      return (val / fromRate) * toRate;
    }
    const list = STATIC_UNITS[category];
    const f1 = list.find((u) => u.code === from)?.factor ?? 1;
    const f2 = list.find((u) => u.code === to)?.factor ?? 1;
    return (val * f1) / f2;
  };

  const numericInput = Number.parseFloat(inputValue);
  const safeInput = Number.isFinite(numericInput) ? numericInput : 0;
  const convertedResult = convertValue(safeInput, fromUnit, toUnit);
  const formattedResult = formatConvertedNumber(convertedResult);

  const handleSwap = () => {
    setFromUnit(toUnit);
    setToUnit(fromUnit);
  };

  const handleCopy = () => {
    const cleanText = String(
      Number.isFinite(convertedResult) ? Number(convertedResult.toFixed(6)) : 0
    );
    navigator.clipboard?.writeText(cleanText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const quickOtherUnits = units.filter((u) => u.code !== fromUnit && u.code !== toUnit).slice(0, 4);

  return (
    <div className="flex flex-col h-full bg-[#F6F7FB] dark:bg-[#0A0C10]">
      <div className="px-4 pt-4 pb-2 shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-center">
          Home
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-4">
        <div className="rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200/80 dark:border-[#282E3D] p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Smart Converter
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Currency, length, weight, temperature, data & time
              </p>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-400 text-[10px] font-bold uppercase tracking-wider">
              {category}
            </span>
          </div>

          {/* Category Switcher */}
          <div className="grid grid-cols-3 gap-1.5">
            {CATEGORIES.map((cat) => {
              const IconComp = cat.Icon;
              const isSelected = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#5458F7] border-[#5458F7] text-white'
                      : 'bg-slate-50 dark:bg-[#0A0C10] border-slate-200 dark:border-[#242B3D] text-slate-600 dark:text-slate-300 hover:border-slate-400'
                  }`}
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* From Input */}
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                From
              </span>
              <select
                value={fromUnit}
                onChange={(e) => setFromUnit(e.target.value)}
                aria-label="From unit"
                className="bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                {units.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.code} — {u.label}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              inputMode="decimal"
              value={inputValue}
              onChange={(e) => {
                const val = e.target.value;
                if (/^-?\d*\.?\d*$/.test(val)) {
                  setInputValue(val);
                }
              }}
              placeholder="0"
              className="w-full bg-transparent text-2xl font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none"
            />

            <div className="flex items-center gap-1.5 pt-1">
              {['1', '10', '100', '1000'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setInputValue(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    inputValue === preset
                      ? 'bg-indigo-500/20 text-indigo-400'
                      : 'bg-slate-200/70 dark:bg-[#14171F] text-slate-600 dark:text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Swap Button */}
          <div className="flex justify-center -my-1.5 relative z-10">
            <button
              type="button"
              onClick={handleSwap}
              aria-label="Swap units"
              className="w-10 h-10 rounded-full bg-[#5458F7] hover:bg-[#494DE8] active:scale-95 text-white shadow-md flex items-center justify-center transition-all cursor-pointer"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>

          {/* To Result */}
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Converted Result
              </span>
              <select
                value={toUnit}
                onChange={(e) => setToUnit(e.target.value)}
                aria-label="To unit"
                className="bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                {units.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.code} — {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="text-2xl font-bold text-emerald-500 tabular-nums truncate">
                {formattedResult} <span className="text-sm font-semibold">{toUnit}</span>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#282E3D] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              1 {fromUnit} = {formatConvertedNumber(convertValue(1, fromUnit, toUnit))} {toUnit}
            </div>
          </div>
        </div>

        {/* All Quick Conversions */}
        {quickOtherUnits.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200/80 dark:border-[#282E3D] p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick Equivalents ({safeInput} {fromUnit})
            </div>
            <div className="grid grid-cols-2 gap-2">
              {quickOtherUnits.map((unit) => (
                <button
                  key={unit.code}
                  type="button"
                  onClick={() => setToUnit(unit.code)}
                  className="rounded-xl bg-slate-50 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242B3D] px-3 py-2.5 text-left hover:border-indigo-500/50 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums truncate">
                    {formatConvertedNumber(convertValue(safeInput, fromUnit, unit.code))}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {unit.label}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
