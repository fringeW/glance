import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  CarouselScheduleStep,
  CityConfig,
  CityWeather,
  FXPairConfig,
  NightModeConfig,
  StockCardMetric,
  TempUnit,
  WeatherKind,
  WeatherResponse,
} from './types';
import {
  getCityClock,
  getMoonPhase,
  isNightQuietHours,
  parseMinutesFromHHMM,
} from './utils/time';
import {
  readStorage,
  readStorageJSON,
  removeStorageKeys,
  writeStorage,
  writeStorageJSON,
} from './utils/storage';
import { describeWMO } from './utils/weather';
import { computeTargetSky, getSkyThemeMode } from './canvas/skyPalettes';
import { AtmosphereCanvas } from './canvas/AtmosphereCanvas';
import { TopControls } from './components/TopControls';
import { HeroSpotlight } from './components/HeroSpotlight';
import { InsightsBand } from './components/InsightsBand';
import { CityCard } from './components/CityCard';
import { STOCKS_STORAGE_KEY, StocksDashboard } from './components/StocksDashboard';
import { CalendarDashboard } from './components/CalendarDashboard';
import { NEWS_STORAGE_KEY, NewsDashboard } from './components/NewsDashboard';
import { PhotosDashboard } from './components/PhotosDashboard';
import { WORLD_STORAGE_KEY, WorldDashboard } from './components/WorldDashboard';
import { PasscodeGate } from './components/PasscodeGate';
import { RotateCountdown } from './components/RotateCountdown';
import { AmbientScreen } from './components/AmbientScreen';

var WEATHER_STORAGE_KEY = 'glance:lastDashboard:v1';
var GPS_STORAGE_KEY = 'glance:lastGps:v1';
var ANIM_STORAGE_KEY = 'glance:animEnabled:v1';
var STOCK_METRIC_STORAGE_KEY = 'glance:stockCardMetric:v1';
var ACTIVE_SLIDE_STORAGE_KEY = 'glance:activeSlide:v1';
var UNITS_STORAGE_KEY = 'glance:units:v1';
// Slide order (top to bottom): weather, stocks, calendar, world, news, photos
var NEWS_SLIDE = 4;
var PHOTOS_SLIDE = 5;
var TOTAL_SLIDES = 6;

interface GpsCoords {
  lat: number;
  lon: number;
}

function readCachedGps(): GpsCoords | null {
  var parsed = readStorageJSON<GpsCoords>(GPS_STORAGE_KEY);
  if (
    parsed &&
    typeof parsed.lat === 'number' &&
    typeof parsed.lon === 'number' &&
    isFinite(parsed.lat) &&
    isFinite(parsed.lon)
  ) {
    return parsed;
  }
  return null;
}

function writeCachedGps(coords: GpsCoords): void {
  writeStorageJSON(GPS_STORAGE_KEY, coords);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLon = (lon2 - lon1) * toRad;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) *
      Math.cos(lat2 * toRad) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface ResolvedRotationStep {
  slide: number;
  seconds: number;
}

var DEFAULT_ROTATION_SCHEDULE: ResolvedRotationStep[] = [
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: 0, seconds: 15 }, // weather
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: 1, seconds: 15 }, // stocks
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: 2, seconds: 15 }, // calendar
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: 3, seconds: 15 }, // world
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: NEWS_SLIDE, seconds: 30 }, // news
];

function slideNameToIndex(name: string): number {
  var lower = (name || '').toLowerCase();
  if (lower === 'weather') return 0;
  if (lower === 'stocks' || lower === 'stock') return 1;
  if (lower === 'calendar') return 2;
  if (lower === 'world' || lower === 'map') return 3;
  if (lower === 'news' || lower === 'headlines') return NEWS_SLIDE;
  if (lower === 'photos' || lower === 'photo') return PHOTOS_SLIDE;
  return -1;
}

function resolveEnabledSlides(
  raw: {
    weather?: boolean;
    stocks?: boolean;
    calendar?: boolean;
    world?: boolean;
    news?: boolean;
    photos?: boolean;
  } | undefined
): { [idx: number]: boolean } {
  var map: { [idx: number]: boolean } = {
    0: !raw || raw.weather !== false,
    1: !raw || raw.stocks !== false,
    2: !raw || raw.calendar !== false,
    3: !raw || raw.world !== false,
    4: !raw || raw.news !== false,
    5: !raw || raw.photos !== false,
  };
  var anyOn = false;
  for (var i = 0; i < TOTAL_SLIDES; i++) {
    if (map[i]) {
      anyOn = true;
      break;
    }
  }
  if (!anyOn) {
    map[0] = true;
  }
  return map;
}

function resolveRotationSchedule(
  rawSchedule: CarouselScheduleStep[] | undefined,
  fallbackSeconds: number,
  enabledSlides: { [idx: number]: boolean }
): ResolvedRotationStep[] {
  var base: ResolvedRotationStep[] = [];
  if (!rawSchedule || rawSchedule.length === 0) {
    base = DEFAULT_ROTATION_SCHEDULE;
  } else {
    for (var i = 0; i < rawSchedule.length; i++) {
      var step = rawSchedule[i];
      if (!step) continue;
      var slideIdx = slideNameToIndex(step.slide);
      if (slideIdx < 0) continue;
      var sec =
        typeof step.seconds === 'number' && step.seconds >= 5
          ? step.seconds
          : fallbackSeconds;
      base.push({ slide: slideIdx, seconds: sec });
    }
    if (base.length === 0) {
      base = DEFAULT_ROTATION_SCHEDULE;
    }
  }

  // Skip disabled slides from auto-rotation and collapse adjacent duplicates
  // created by removing a slide between two identical steps (e.g. photos -> weather(off) -> photos).
  var out: ResolvedRotationStep[] = [];
  for (var j = 0; j < base.length; j++) {
    var s = base[j];
    if (!enabledSlides[s.slide]) continue;
    if (out.length > 0 && out[out.length - 1].slide === s.slide) continue;
    out.push(s);
  }
  if (out.length > 1 && out[0].slide === out[out.length - 1].slide) {
    out.pop();
  }
  return out;
}

interface DemoOverride {
  weatherKind?: WeatherKind;
  cloudCover?: number;
  windKmh?: number;
  minutesSinceMidnight?: number;
  disableNightQuiet?: boolean;
  forceAmbient?: boolean; // ?demo=ambient shows the night ambient screen any time
}

function getDemoOverride(): DemoOverride | null {
  try {
    var search = window.location.search || '';
    var match = search.match(/[?&]demo=([a-z-]+)/i);
    if (!match) return null;
    var mode = match[1].toLowerCase();
    if (mode === 'rain') {
      return { weatherKind: 'rain', cloudCover: 88, windKmh: 22, disableNightQuiet: true };
    }
    if (mode === 'snow') {
      return { weatherKind: 'snow', cloudCover: 78, windKmh: 16, disableNightQuiet: true };
    }
    if (mode === 'storm') {
      return { weatherKind: 'storm', cloudCover: 96, windKmh: 34, disableNightQuiet: true };
    }
    if (mode === 'fog') {
      return { weatherKind: 'fog', cloudCover: 85, windKmh: 10, disableNightQuiet: true };
    }
    if (mode === 'cloudy') {
      return { weatherKind: 'cloudy', cloudCover: 82, windKmh: 18, disableNightQuiet: true };
    }
    if (mode === 'wind') {
      return { weatherKind: 'partly-cloudy', cloudCover: 45, windKmh: 36, disableNightQuiet: true };
    }
    if (mode === 'day') {
      return {
        weatherKind: 'partly-cloudy',
        cloudCover: 38,
        windKmh: 14,
        minutesSinceMidnight: 13 * 60,
        disableNightQuiet: true,
      };
    }
    if (mode === 'sunset') {
      return {
        weatherKind: 'partly-cloudy',
        cloudCover: 48,
        windKmh: 12,
        minutesSinceMidnight: 16 * 60 + 45,
        disableNightQuiet: true,
      };
    }
    if (mode === 'ambient') {
      return { forceAmbient: true };
    }
    if (mode === 'night') {
      return {
        weatherKind: 'clear',
        cloudCover: 18,
        windKmh: 10,
        minutesSinceMidnight: 22 * 60,
        disableNightQuiet: true,
      };
    }
  } catch (_err) {
    // Ignore URL parse errors
  }
  return null;
}

var EMPTY_CITIES: CityConfig[] = [];
var EMPTY_FX_PAIRS: FXPairConfig[] = [];
var DEFAULT_NIGHT_MODE: NightModeConfig = {
  enabled: true,
  startHour: 23,
  endHour: 7,
  dimOpacity: 0.55,
};
var DEMO_OVERRIDE = getDemoOverride();

function readCachedWeather(): WeatherResponse | null {
  var parsed = readStorageJSON<WeatherResponse>(WEATHER_STORAGE_KEY);
  if (parsed && parsed.config && parsed.config.cities && parsed.config.cities.length > 0) {
    return parsed;
  }
  return null;
}

function writeCachedWeather(data: WeatherResponse): void {
  writeStorageJSON(WEATHER_STORAGE_KEY, data);
}

function readStoredAnimEnabled(): boolean {
  var saved = readStorage(ANIM_STORAGE_KEY);
  if (saved === '0') return false;
  if (saved === '1') return true;
  return true;
}

function writeStoredAnimEnabled(enabled: boolean): void {
  writeStorage(ANIM_STORAGE_KEY, enabled ? '1' : '0');
}

function readStoredStockMetric(): StockCardMetric {
  var saved = readStorage(STOCK_METRIC_STORAGE_KEY);
  if (saved === 'abs' || saved === 'pct' || saved === 'mcap') {
    return saved;
  }
  return 'pct';
}

function writeStoredStockMetric(metric: StockCardMetric): void {
  writeStorage(STOCK_METRIC_STORAGE_KEY, metric);
}

function readStoredUnits(): TempUnit | null {
  var saved = readStorage(UNITS_STORAGE_KEY);
  if (saved === 'F' || saved === 'C') return saved;
  return null;
}

function writeStoredUnits(unit: TempUnit): void {
  writeStorage(UNITS_STORAGE_KEY, unit);
}

function readStoredActiveSlide(): number {
  var saved = readStorage(ACTIVE_SLIDE_STORAGE_KEY);
  if (saved !== null) {
    var parsed = parseInt(saved, 10);
    if (!isNaN(parsed) && parsed >= 0 && parsed < TOTAL_SLIDES) {
      return parsed;
    }
  }
  return 0;
}

function writeStoredActiveSlide(slide: number): void {
  writeStorage(ACTIVE_SLIDE_STORAGE_KEY, String(slide));
}

/** Safari 12-safe ancestor class check so touches inside horizontally scrollable strips don't trigger carousel swipes. */
function isInsideClass(target: EventTarget | null, className: string): boolean {
  var node = target as HTMLElement | null;
  while (node && node !== document.body) {
