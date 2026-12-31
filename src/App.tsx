import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  CalendarEvent,
  CalendarResponse,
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
  MONTHS_LONG,
  getCityClock,
  getMoonPhase,
  isNightQuietHours,
  pad2,
  parseMinutesFromHHMM,
} from './utils/time';
import {
  diffDateKeys,
  getNextUpcomingHoliday,
  getTodayParts,
  getUSHolidaysForYear,
  parseDateKey,
  toDateKey,
} from './utils/calendar';
import type { USHolidayInfo } from './utils/calendar';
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
var ACTIVE_SLIDE_STORAGE_KEY = 'glance:activeSlide:v2';
var UNITS_STORAGE_KEY = 'glance:units:v1';
var PIN_FIRST_STORAGE_KEY = 'glance:pinFirstSlide:v1';

// Slide order (top to bottom): desket(new first screen), weather(original), stocks, calendar, world, news, photos
var DESKET_SLIDE = 0;
var WEATHER_SLIDE = 1;
var STOCKS_SLIDE = 2;
var CALENDAR_SLIDE = 3;
var WORLD_SLIDE = 4;
var NEWS_SLIDE = 5;
var PHOTOS_SLIDE = 6;
var TOTAL_SLIDES = 7;

// 고정 D-Day를 쓰려면 예: '2027-06-01' 입력 (비워두면 다가오는 일정 또는 한국 공휴일 자동 표시)
var CUSTOM_DDAY_DATE = '';
var CUSTOM_DDAY_TITLE = 'D-Day';

var DESKET_WEEKDAYS_SUN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface GpsCoords {
  lat: number;
  lon: number;
}

type GpsStatus = 'idle' | 'locating' | 'ok' | 'denied' | 'error';

interface AirQualityData {
  pm10: number | null;
  pm25: number | null;
}

var FALLBACK_CITY_COORDS: { [key: string]: GpsCoords } = {
  busan: { lat: 35.1796, lon: 129.0756 },
  '부산': { lat: 35.1796, lon: 129.0756 },
  yangsan: { lat: 35.342, lon: 129.0336 },
  '양산': { lat: 35.342, lon: 129.0336 },
  ulsan: { lat: 35.5372, lon: 129.3167 },
  '울산': { lat: 35.5372, lon: 129.3167 },
  daegu: { lat: 35.8703, lon: 128.5911 },
  '대구': { lat: 35.8703, lon: 128.5911 },
  changwon: { lat: 35.228, lon: 128.6811 },
  '창원': { lat: 35.228, lon: 128.6811 },
  gimhae: { lat: 35.2285, lon: 128.8894 },
  '김해': { lat: 35.2285, lon: 128.8894 },
  gyeongju: { lat: 35.8562, lon: 129.2247 },
  '경주': { lat: 35.8562, lon: 129.2247 },
  pohang: { lat: 36.019, lon: 129.3435 },
  '포항': { lat: 36.019, lon: 129.3435 },
  seoul: { lat: 37.5665, lon: 126.978 },
  '서울': { lat: 37.5665, lon: 126.978 },
  incheon: { lat: 37.4563, lon: 126.7052 },
  '인천': { lat: 37.4563, lon: 126.7052 },
  daejeon: { lat: 36.3504, lon: 127.3845 },
  '대전': { lat: 36.3504, lon: 127.3845 },
  gwangju: { lat: 35.1595, lon: 126.8526 },
  '광주': { lat: 35.1595, lon: 126.8526 },
  jeju: { lat: 33.4996, lon: 126.5312 },
  '제주': { lat: 33.4996, lon: 126.5312 },
};

function resolveCityCoords(city: CityConfig): GpsCoords | null {
  var raw = city as unknown as {
    lat?: number | string;
    lon?: number | string;
    lng?: number | string;
    latitude?: number | string;
    longitude?: number | string;
  };
  var latVal =
    raw.lat !== undefined
      ? Number(raw.lat)
      : raw.latitude !== undefined
        ? Number(raw.latitude)
        : NaN;
  var lonVal =
    raw.lon !== undefined
      ? Number(raw.lon)
      : raw.lng !== undefined
        ? Number(raw.lng)
        : raw.longitude !== undefined
          ? Number(raw.longitude)
          : NaN;
  if (isFinite(latVal) && isFinite(lonVal)) {
    return { lat: latVal, lon: lonVal };
  }
  var idKey = (city.id || '').trim().toLowerCase();
  if (idKey && FALLBACK_CITY_COORDS[idKey]) {
    return FALLBACK_CITY_COORDS[idKey];
  }
  var nameKey = (city.name || '').trim().toLowerCase();
  if (nameKey && FALLBACK_CITY_COORDS[nameKey]) {
    return FALLBACK_CITY_COORDS[nameKey];
  }
  return null;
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

function extractDeskWeather(
  weather: CityWeather | undefined,
  units: TempUnit
): {
  tempDisplay: string;
  humidityDisplay: string;
  pm10: number | null;
  pm25: number | null;
} {
  if (!weather) {
    return { tempDisplay: '--', humidityDisplay: '--', pm10: null, pm25: null };
  }
  var w = weather as unknown as { [key: string]: unknown };
  var tempVal: number | null = null;

  if (units === 'F' && typeof w.tempF === 'number' && isFinite(w.tempF)) {
    tempVal = w.tempF;
  } else if (units === 'F' && typeof w.temperatureF === 'number' && isFinite(w.temperatureF)) {
    tempVal = w.temperatureF;
  } else if (typeof w.tempC === 'number' && isFinite(w.tempC)) {
    tempVal = units === 'F' ? (w.tempC * 9) / 5 + 32 : w.tempC;
  } else if (typeof w.temperatureC === 'number' && isFinite(w.temperatureC)) {
    tempVal = units === 'F' ? (w.temperatureC * 9) / 5 + 32 : w.temperatureC;
  } else if (units === 'C' && typeof w.tempF === 'number' && isFinite(w.tempF)) {
    tempVal = ((w.tempF - 32) * 5) / 9;
  } else if (units === 'C' && typeof w.temperatureF === 'number' && isFinite(w.temperatureF)) {
    tempVal = ((w.temperatureF - 32) * 5) / 9;
  } else if (typeof w.temp === 'number' && isFinite(w.temp)) {
    tempVal = units === 'F' ? (w.temp * 9) / 5 + 32 : w.temp;
  } else if (typeof w.temperature === 'number' && isFinite(w.temperature)) {
    tempVal = units === 'F' ? (w.temperature * 9) / 5 + 32 : w.temperature;
  } else if (typeof w.currentTemp === 'number' && isFinite(w.currentTemp)) {
    tempVal = units === 'F' ? (w.currentTemp * 9) / 5 + 32 : w.currentTemp;
  }

  var humVal: number | null = null;
  if (typeof w.humidity === 'number' && isFinite(w.humidity)) {
    humVal = w.humidity;
  } else if (typeof w.humidityPct === 'number' && isFinite(w.humidityPct)) {
    humVal = w.humidityPct;
  } else if (typeof w.relativeHumidity === 'number' && isFinite(w.relativeHumidity)) {
    humVal = w.relativeHumidity;
  }

  var pm10 = typeof w.pm10 === 'number' && isFinite(w.pm10) ? w.pm10 : null;
  var pm25 =
    typeof w.pm2_5 === 'number' && isFinite(w.pm2_5)
      ? w.pm2_5
      : typeof w.pm25 === 'number' && isFinite(w.pm25)
        ? w.pm25
        : null;

  return {
    tempDisplay: tempVal !== null ? String(Math.round(tempVal)) : '--',
    humidityDisplay: humVal !== null ? String(Math.round(humVal)) : '--',
    pm10: pm10,
    pm25: pm25,
  };
}

function getKoreanWeatherLabel(code: number | undefined): string {
  if (typeof code !== 'number') return '맑음';
  if (code === 0) return '맑음';
  if (code === 1) return '대체로 맑음';
  if (code === 2) return '구름 조금';
  if (code === 3) return '흐림';
  if (code === 45 || code === 48) return '안개';
  if (code >= 51 && code <= 57) return '이슬비';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return '비';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '눈';
  if (code >= 95) return '뇌우';
  return '흐림';
}

interface DeskCalendarCell {
  year: number;
  month: number;
  day: number;
  dateKey: string;
  inCurrentMonth: boolean;
  weekday: number; // 0=Sun..6=Sat
  isToday: boolean;
}

function buildMonthGridSunday(year: number, month: number, todayKey: string): DeskCalendarCell[] {
  var first = new Date(year, month - 1, 1);
  var offset = first.getDay(); // 0=Sun..6=Sat
  var cells: DeskCalendarCell[] = [];
  for (var i = 0; i < 42; i++) {
    var d = new Date(year, month - 1, 1 - offset + i);
    var cy = d.getFullYear();
    var cm = d.getMonth() + 1;
    var cd = d.getDate();
    var dk = toDateKey(cy, cm, cd);
    cells.push({
      year: cy,
      month: cm,
      day: cd,
      dateKey: dk,
      inCurrentMonth: cy === year && cm === month,
      weekday: i % 7,
      isToday: dk === todayKey,
    });
  }
  return cells;
}

function getPmGaugeStyle(val: number | null, isPm25: boolean): { color: string; ratio: number } {
  if (val === null || !isFinite(val)) {
    return { color: 'rgba(255, 255, 255, 0.18)', ratio: 0 };
  }
  var maxScale = isPm25 ? 100 : 180;
  var ratio = Math.max(0.08, Math.min(1, val / maxScale));
  if (isPm25) {
    if (val <= 15) return { color: '#38bdf8', ratio: ratio };
    if (val <= 35) return { color: '#22c55e', ratio: ratio };
    if (val <= 75) return { color: '#eab308', ratio: ratio };
    return { color: '#ef4444', ratio: ratio };
  }
  if (val <= 30) return { color: '#38bdf8', ratio: ratio };
  if (val <= 80) return { color: '#22c55e', ratio: ratio };
  if (val <= 150) return { color: '#eab308', ratio: ratio };
  return { color: '#ef4444', ratio: ratio };
}

interface ResolvedRotationStep {
  slide: number;
  seconds: number;
}

var DEFAULT_ROTATION_SCHEDULE: ResolvedRotationStep[] = [
  { slide: DESKET_SLIDE, seconds: 30 }, // desket first screen
  { slide: WEATHER_SLIDE, seconds: 15 }, // original weather
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: STOCKS_SLIDE, seconds: 15 }, // stocks
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: CALENDAR_SLIDE, seconds: 15 }, // calendar
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: WORLD_SLIDE, seconds: 15 }, // world
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: NEWS_SLIDE, seconds: 30 }, // news
];

function slideNameToIndex(name: string): number {
  var lower = (name || '').toLowerCase();
  if (lower === 'desket' || lower === 'clock' || lower === 'home') return DESKET_SLIDE;
  if (lower === 'weather') return WEATHER_SLIDE;
  if (lower === 'stocks' || lower === 'stock') return STOCKS_SLIDE;
  if (lower === 'calendar') return CALENDAR_SLIDE;
  if (lower === 'world' || lower === 'map') return WORLD_SLIDE;
  if (lower === 'news' || lower === 'headlines') return NEWS_SLIDE;
  if (lower === 'photos' || lower === 'photo') return PHOTOS_SLIDE;
  return -1;
}

function resolveEnabledSlides(
  raw: {
    desket?: boolean;
    weather?: boolean;
    stocks?: boolean;
    calendar?: boolean;
    world?: boolean;
    news?: boolean;
    photos?: boolean;
  } | undefined
): { [idx: number]: boolean } {
  var map: { [idx: number]: boolean } = {
    0: !raw || raw.desket !== false,
    1: !raw || raw.weather !== false,
    2: !raw || raw.stocks !== false,
    3: !raw || raw.calendar !== false,
    4: !raw || raw.world !== false,
    5: !raw || raw.news !== false,
    6: !raw || raw.photos !== false,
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
    var hasDesket = false;
    for (var i = 0; i < rawSchedule.length; i++) {
      var step = rawSchedule[i];
      if (!step) continue;
      var slideIdx = slideNameToIndex(step.slide);
      if (slideIdx < 0) continue;
      if (slideIdx === DESKET_SLIDE) hasDesket = true;
      var sec =
        typeof step.seconds === 'number' && step.seconds >= 5
          ? step.seconds
          : fallbackSeconds;
      base.push({ slide: slideIdx, seconds: sec });
    }
    if (base.length === 0) {
      base = DEFAULT_ROTATION_SCHEDULE;
    } else if (!hasDesket && enabledSlides[DESKET_SLIDE]) {
      base = [{ slide: DESKET_SLIDE, seconds: 30 }].concat(base);
    }
  }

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
  forceAmbient?: boolean;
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

function readStoredPinFirstSlide(): boolean {
  return readStorage(PIN_FIRST_STORAGE_KEY) === '1';
}

function writeStoredPinFirstSlide(pinned: boolean): void {
  writeStorage(PIN_FIRST_STORAGE_KEY, pinned ? '1' : '0');
}

function readStoredActiveSlide(): number {
  var saved = readStorage(ACTIVE_SLIDE_STORAGE_KEY);
  if (saved !== null) {
    var parsed = parseInt(saved, 10);
    if (!isNaN(parsed) && parsed >= 0 && parsed < TOTAL_SLIDES) {
      return parsed;
    }
  }
  return DESKET_SLIDE;
}

function writeStoredActiveSlide(slide: number): void {
  writeStorage(ACTIVE_SLIDE_STORAGE_KEY, String(slide));
}

function isInsideClass(target: EventTarget | null, className: string): boolean {
  var node = target as HTMLElement | null;
  while (node && node !== document.body) {
    if (node.classList && node.classList.contains(className)) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

function toHex2(n: number): string {
  var c = Math.max(0, Math.min(255, Math.round(n)));
  var h = c.toString(16);
  return h.length < 2 ? '0' + h : h;
}

function setThemeColorMeta(hex: string): void {
  try {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && meta.getAttribute('content') !== hex) {
      meta.setAttribute('content', hex);
    }
    if (document.documentElement) {
      document.documentElement.style.backgroundColor = hex;
    }
    if (document.body) {
      document.body.style.backgroundColor = hex;
    }
  } catch (_err) {
    // Ignore DOM errors
  }
}

var CACHED_DATA_KEYS = [
  WEATHER_STORAGE_KEY,
  GPS_STORAGE_KEY,
  STOCKS_STORAGE_KEY,
  WORLD_STORAGE_KEY,
  NEWS_STORAGE_KEY,
];

function clearCachedDashboardData(): void {
  removeStorageKeys(CACHED_DATA_KEYS);
  if ('caches' in window) {
    try {
      window.caches
        .keys()
        .then(function (keys) {
          for (var i = 0; i < keys.length; i++) {
            if (keys[i].indexOf('glance-api-') === 0) {
              window.caches.delete(keys[i]);
            }
          }
        })
        .catch(function () {});
    } catch (_err) {
      // Ignore Cache Storage errors
    }
  }
}

function DesketWeatherIcon(props: { code: number | undefined; isDay: boolean }) {
  var code = typeof props.code === 'number' ? props.code : 0;
  if (code <= 1) {
    if (!props.isDay) {
      return (
        <svg width="46" height="46" viewBox="0 0 24 24" fill="#f8fafc" aria-hidden="true">
          <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a.6.6 0 0 0-.75-.73A9.5 9.5 0 1 0 21.23 15.25a.6.6 0 0 0-.73-.75z" />
        </svg>
      );
    }
    return (
      <svg
        width="46"
        height="46"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#fbbf24"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4.5" fill="#fbbf24" />
        <line x1="12" y1="2" x2="12" y2="4.5" />
        <line x1="12" y1="19.5" x2="12" y2="22" />
        <line x1="2" y1="12" x2="4.5" y2="12" />
        <line x1="19.5" y1="12" x2="22" y2="12" />
        <line x1="4.9" y1="4.9" x2="6.7" y2="6.7" />
        <line x1="17.3" y1="17.3" x2="19.1" y2="19.1" />
        <line x1="19.1" y1="4.9" x2="17.3" y2="6.7" />
        <line x1="6.7" y1="17.3" x2="4.9" y2="19.1" />
      </svg>
    );
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return (
      <svg
        width="46"
        height="46"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#60a5fa"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M6.5 16.5h11a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.2 8.5a3.5 3.5 0 0 0-1.7 8z"
          fill="rgba(148,163,184,0.25)"
          stroke="#cbd5e1"
        />
        <line x1="8.5" y1="19" x2="7.5" y2="21.5" />
        <line x1="12.5" y1="19" x2="11.5" y2="21.5" />
        <line x1="16.5" y1="19" x2="15.5" y2="21.5" />
      </svg>
    );
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return (
      <svg
        width="46"
        height="46"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#e2e8f0"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M6.5 16.5h11a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.2 8.5a3.5 3.5 0 0 0-1.7 8z"
          fill="rgba(226,232,240,0.2)"
        />
        <circle cx="8.5" cy="20" r="1" fill="#e2e8f0" />
        <circle cx="12.5" cy="20.5" r="1" fill="#e2e8f0" />
        <circle cx="16.5" cy="20" r="1" fill="#e2e8f0" />
      </svg>
    );
  }
  return (
    <svg
      width="46"
      height="46"
      viewBox="0 0 24 24"
      fill="rgba(226,232,240,0.22)"
      stroke="#e2e8f0"
      stroke-width="1.9"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6.5 18h11a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.2 10a3.5 3.5 0 0 0-1.7 8z" />
    </svg>
  );
}

function PmArcGauge(props: { label: string; value: number | null; isPm25: boolean }) {
  var st = getPmGaugeStyle(props.value, props.isPm25);
  var r = 21;
  var circ = 2 * Math.PI * r;
  var arcLen = circ * 0.72;
  var filledLen = arcLen * st.ratio;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <span
        style={{
          fontSize: '11px',
          fontWeight: 600,
          color: 'rgba(255, 255, 255, 0.42)',
          letterSpacing: '0.04em',
          writingMode: 'vertical-rl',
          transform: 'rotate(180deg)',
        }}
      >
        {props.label}
      </span>
      <div style={{ position: 'relative', width: '54px', height: '54px' }}>
        <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden="true">
          <circle
            cx="27"
            cy="27"
            r={r}
            fill="none"
            stroke="rgba(255, 255, 255, 0.1)"
            stroke-width="4.2"
            stroke-dasharray={String(arcLen) + ' ' + String(circ)}
            stroke-linecap="round"
            transform="rotate(140 27 27)"
          />
          {props.value !== null ? (
            <circle
              cx="27"
              cy="27"
              r={r}
              fill="none"
              stroke={st.color}
              stroke-width="4.2"
              stroke-dasharray={String(filledLen) + ' ' + String(circ)}
              stroke-linecap="round"
              transform="rotate(140 27 27)"
            />
          ) : null}
        </svg>
        <span
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '15px',
            fontWeight: 700,
            color: '#f8fafc',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {props.value !== null ? Math.round(props.value) : '--'}
        </span>
      </div>
    </div>
  );
}

export function App() {
  var _authState = useState<'checking' | 'locked' | 'unlocked'>('checking');
  var authState = _authState[0];
  var setAuthState = _authState[1];

  var _misconfigState = useState<boolean>(false);
  var isMisconfigured = _misconfigState[0];
  var setIsMisconfigured = _misconfigState[1];

  var _authErrState = useState<string | null>(null);
  var authInitError = _authErrState[0];
  var setAuthInitError = _authErrState[1];

  useEffect(function () {
    var cancelled = false;

    fetch('/api/auth', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error('HTTP ' + String(resp.status));
        }
        return resp.json();
      })
      .then(function (json: {
        authenticated?: boolean;
        required?: boolean;
        misconfigured?: boolean;
      }) {
        if (cancelled) return;
        if (json && json.authenticated) {
          setIsMisconfigured(false);
          setAuthInitError(null);
          setAuthState('unlocked');
          return;
        }
        clearCachedDashboardData();
        setIsMisconfigured(Boolean(json && json.misconfigured));
        setAuthInitError(null);
        setAuthState('locked');
      })
      .catch(function () {
        if (cancelled) return;
        clearCachedDashboardData();
        setIsMisconfigured(false);
        setAuthInitError('Unable to verify session — enter PIN to retry');
        setAuthState('locked');
      });

    return function () {
      cancelled = true;
    };
  }, []);

  useEffect(
    function () {
      if (authState === 'locked') {
        setThemeColorMeta('#0b1322');
      }
    },
    [authState]
  );

  function handleUnauthorized() {
    clearCachedDashboardData();
    setAuthState('locked');
  }

  function handleUnlocked() {
    setAuthInitError(null);
    setAuthState('unlocked');
  }

  if (authState === 'checking') {
    return <div class="pin-gate pin-gate-checking" aria-busy="true" />;
  }

  if (authState === 'locked') {
    return (
      <PasscodeGate
        misconfigured={isMisconfigured}
        initialError={authInitError}
        onUnlocked={handleUnlocked}
      />
    );
  }

  return <DashboardShell onUnauthorized={handleUnauthorized} />;
}

interface DashboardShellProps {
  onUnauthorized: () => void;
}

function DashboardShell(props: DashboardShellProps) {
  var _dataState = useState<WeatherResponse | null>(function () {
    return readCachedWeather();
  });
  var data = _dataState[0];
  var setData = _dataState[1];

  var _gpsState = useState<GpsCoords | null>(function () {
    return readCachedGps();
  });
  var gpsCoords = _gpsState[0];
  var setGpsCoords = _gpsState[1];

  var _gpsStatusState = useState<GpsStatus>(function () {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator
      ? 'locating'
      : 'error';
  });
  var gpsStatus = _gpsStatusState[0];
  var setGpsStatus = _gpsStatusState[1];
  var gpsStatusRef = useRef<GpsStatus>(gpsStatus);
  gpsStatusRef.current = gpsStatus;
  var requestGpsRef = useRef<((forceFresh?: boolean) => void) | null>(null);

  var _nowState = useState<number>(function () {
    return Date.now();
  });
  var nowMs = _nowState[0];
  var setNowMs = _nowState[1];

  var _pinFirstState = useState<boolean>(function () {
    return readStoredPinFirstSlide();
  });
  var isFirstSlidePinned = _pinFirstState[0];
  var setIsFirstSlidePinned = _pinFirstState[1];

  var _slideState = useState<number>(function () {
    return readStoredPinFirstSlide() ? DESKET_SLIDE : readStoredActiveSlide();
  });
  var activeSlide = _slideState[0];
  var setActiveSlide = _slideState[1];

  var prevSavedSlideRef = useRef<number>(activeSlide);
  useEffect(
    function () {
      if (prevSavedSlideRef.current !== activeSlide) {
        prevSavedSlideRef.current = activeSlide;
        writeStoredActiveSlide(activeSlide);
      }
    },
    [activeSlide]
  );

  var _selectedState = useState<string | null>(null);
  var selectedCityId = _selectedState[0];
  var setSelectedCityId = _selectedState[1];

  var _unitOverrideState = useState<TempUnit | null>(function () {
    return readStoredUnits();
  });
  var unitOverride = _unitOverrideState[0];
  var setUnitOverride = _unitOverrideState[1];

  var _animState = useState<boolean>(function () {
    return readStoredAnimEnabled();
  });
  var animEnabled = _animState[0];
  var setAnimEnabled = _animState[1];

  var _stockMetricState = useState<StockCardMetric>(function () {
    return readStoredStockMetric();
  });
  var stockMetric = _stockMetricState[0];
  var setStockMetric = _stockMetricState[1];

  var _refreshState = useState<boolean>(false);
  var isRefreshing = _refreshState[0];
  var setIsRefreshing = _refreshState[1];

  var _staleState = useState<boolean>(false);
  var isStale = _staleState[0];
  var setIsStale = _staleState[1];

  var _errorState = useState<string | null>(null);
  var loadError = _errorState[0];
  var setLoadError = _errorState[1];

  var _readyState = useState<boolean>(false);
  var isReady = _readyState[0];
  var setIsReady = _readyState[1];

  var _preloadState = useState<boolean>(false);
  var preloadReady = _preloadState[0];
  var setPreloadReady = _preloadState[1];

  var _deskCalState = useState<CalendarResponse | null>(null);
  var deskCalData = _deskCalState[0];
  var setDeskCalData = _deskCalState[1];

  var _aqiMapState = useState<{ [cityId: string]: AirQualityData }>({});
  var aqiByCity = _aqiMapState[0];
  var setAqiByCity = _aqiMapState[1];

  var _vpHeightState = useState<number>(function () {
    return typeof window !== 'undefined' ? Math.round(window.innerHeight) : 768;
  });
  var viewportHeight = _vpHeightState[0];
  var setViewportHeight = _vpHeightState[1];

  useEffect(function () {
    function handleResize() {
      var h =
        rootRef.current && rootRef.current.clientHeight > 0
          ? rootRef.current.clientHeight
          : window.innerHeight;
      setViewportHeight(Math.round(h));
    }
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return function () {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  // Fast Wi-Fi / GPS location with 6s watchdog fallback
  useEffect(function () {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('error');
      return;
    }
    var cancelled = false;
    var watchId: number | null = null;
    var pollId: number | null = null;
    var watchdogId: number | null = null;
    var inFlight = false;

    function clearWatchdog() {
      if (watchdogId !== null) {
        window.clearTimeout(watchdogId);
        watchdogId = null;
      }
    }

    function applyPosition(pos: { coords?: { latitude: number; longitude: number } }) {
      if (cancelled || !pos || !pos.coords) return;
      clearWatchdog();
      inFlight = false;
      var lat = pos.coords.latitude;
      var lon = pos.coords.longitude;
      if (!isFinite(lat) || !isFinite(lon)) return;
      var nextCoords: GpsCoords = { lat: lat, lon: lon };
      setGpsStatus('ok');
      setGpsCoords(function (prev) {
        if (
          prev &&
          Math.abs(prev.lat - nextCoords.lat) < 0.0003 &&
          Math.abs(prev.lon - nextCoords.lon) < 0.0003
        ) {
          return prev;
        }
        writeCachedGps(nextCoords);
        return nextCoords;
      });
    }

    function requestFix(forceFresh?: boolean) {
      if (cancelled) return;
      if (inFlight && !forceFresh) return;
      inFlight = true;
      clearWatchdog();
      if (gpsStatusRef.current !== 'ok') {
        setGpsStatus('locating');
      }

      watchdogId = window.setTimeout(function () {
        if (cancelled || !inFlight) return;
        inFlight = false;
        if (gpsStatusRef.current === 'locating') {
          setGpsStatus('error');
        }
      }, 6000);

      try {
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            applyPosition(pos);
            try {
              navigator.geolocation.getCurrentPosition(
                applyPosition,
                function () {},
                { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
              );
            } catch (_e) {}
          },
          function (err: { code?: number }) {
            if (cancelled) return;
            clearWatchdog();
            inFlight = false;
            setGpsStatus(err && err.code === 1 ? 'denied' : 'error');
          },
          {
            enableHighAccuracy: false,
            maximumAge: forceFresh ? 0 : 5 * 60 * 1000,
            timeout: 5500,
          }
        );
      } catch (_err) {
        clearWatchdog();
        inFlight = false;
        setGpsStatus('error');
      }
    }

    function startWatch() {
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch (_e) {}
        watchId = null;
      }
      try {
        watchId = navigator.geolocation.watchPosition(
          applyPosition,
          function (err: { code?: number }) {
            if (cancelled) return;
            if (err && err.code === 1) {
              setGpsStatus('denied');
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: 30 * 1000,
            timeout: 25000,
          }
        );
      } catch (_err) {
        // Ignore watchPosition setup errors
      }
    }

    requestGpsRef.current = function (forceFresh?: boolean) {
      requestFix(Boolean(forceFresh));
      startWatch();
    };

    requestFix(false);
    startWatch();

    pollId = window.setInterval(function () {
      if (!document.hidden) {
        requestFix(false);
      }
    }, 5 * 60 * 1000);

    function handleGeoVisibility() {
      if (!document.hidden) {
        requestFix(false);
      }
    }
    document.addEventListener('visibilitychange', handleGeoVisibility);

    return function () {
      cancelled = true;
      clearWatchdog();
      requestGpsRef.current = null;
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch (_e) {}
      }
      if (pollId !== null) {
        window.clearInterval(pollId);
      }
      document.removeEventListener('visibilitychange', handleGeoVisibility);
    };
  }, []);

  function handleManualGpsRefresh() {
    setSelectedCityId(null);
    if (requestGpsRef.current) {
      requestGpsRef.current(true);
    }
  }

  var _pauseBumpState = useState<number>(0);
  var pauseBump = _pauseBumpState[0];
  var setPauseBump = _pauseBumpState[1];

  var _activityTickState = useState<number>(0);
  var activityTick = _activityTickState[0];
  var setActivityTick = _activityTickState[1];

  var _rotatePausedState = useState<boolean>(false);
  var isRotatePaused = _rotatePausedState[0];
  var setIsRotatePaused = _rotatePausedState[1];

  var _rotateTargetState = useState<number>(0);
  var rotateTargetMs = _rotateTargetState[0];
  var setRotateTargetMs = _rotateTargetState[1];

  var rootRef = useRef<HTMLDivElement | null>(null);
  var bootTimeRef = useRef<number>(Date.now());
  var pollTimerRef = useRef<number | null>(null);
  var reloadTriggeredRef = useRef<boolean>(false);
  var deployedVersionRef = useRef<string | null>(null);
  var touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);
  var autoRotateRef = useRef<boolean>(true);
  var manualPauseUntilRef = useRef<number>(0);
  var _ambientWakeState = useState<number>(0);
  var ambientWakeUntil = _ambientWakeState[0];
  var setAmbientWakeUntil = _ambientWakeState[1];
  var ambientWakeUntilRef = useRef<number>(0);
  var ambientVisibleRef = useRef<boolean>(false);
  var ambientResumeMsRef = useRef<number>(60 * 1000);

  var gestureActiveRef = useRef<boolean>(false);
  var gestureStartMsRef = useRef<number>(0);
  var gesturePendingRef = useRef<boolean>(false);
  var gestureFlushTimerRef = useRef<number | null>(null);
  var manualPauseSecRef = useRef<number>(300);
  var lastPauseBumpMsRef = useRef<number>(0);
  var lastActivityTickMsRef = useRef<number>(0);
  var scheduleIdxRef = useRef<number>(0);

  useEffect(function () {
    var readyId = window.setTimeout(function () {
      setIsReady(true);
    }, 60);
    var preloadId = window.setTimeout(function () {
      setPreloadReady(true);
    }, 3000);
    return function () {
      window.clearTimeout(readyId);
      window.clearTimeout(preloadId);
    };
  }, []);

  function pauseAutoRotate() {
    if (!autoRotateRef.current) {
      return;
    }
    var now = Date.now();
    if (manualPauseSecRef.current > 0) {
      var wasPaused = manualPauseUntilRef.current > now;
      manualPauseUntilRef.current = now + manualPauseSecRef.current * 1000;
      if (!wasPaused) {
        setIsRotatePaused(true);
        setRotateTargetMs(0);
      }
      if (!wasPaused || now - lastPauseBumpMsRef.current >= 1000) {
        lastPauseBumpMsRef.current = now;
        setPauseBump(function (n) {
          return n + 1;
        });
      }
    } else {
      manualPauseUntilRef.current = 0;
      setIsRotatePaused(false);
    }
  }

  function recordUserActivity() {
    var now = Date.now();
    if (ambientWakeUntilRef.current > now) {
      ambientWakeUntilRef.current = now + ambientResumeMsRef.current;
    }
    if (gestureActiveRef.current && now - gestureStartMsRef.current > 10000) {
      gestureActiveRef.current = false;
    }
    if (gestureActiveRef.current) {
      if (autoRotateRef.current && manualPauseSecRef.current > 0) {
        manualPauseUntilRef.current = now + manualPauseSecRef.current * 1000;
      }
      gesturePendingRef.current = true;
      return;
    }
    if (now - lastActivityTickMsRef.current >= 1000) {
      lastActivityTickMsRef.current = now;
      setActivityTick(function (n) {
        return n + 1;
      });
    }
    pauseAutoRotate();
  }

  function handleManualSlideSelect(nextSlide: number) {
    recordUserActivity();
    setActiveSlide(nextSlide);
  }

  function handleTogglePinFirstSlide() {
    var next = !isFirstSlidePinned;
    setIsFirstSlidePinned(next);
    writeStoredPinFirstSlide(next);
    manualPauseUntilRef.current = 0;
    gesturePendingRef.current = false;
    setIsRotatePaused(false);
    if (next) {
      setActiveSlide(DESKET_SLIDE);
      writeStoredActiveSlide(DESKET_SLIDE);
      setRotateTargetMs(0);
    } else {
      setPauseBump(function (n) {
        return n + 1;
      });
    }
  }

  useEffect(function () {
    var rootEl = rootRef.current;
    if (!rootEl) return;
    var target: HTMLDivElement = rootEl;

    function handleInteraction(e: Event) {
      if (e && e.isTrusted === false) return;
      if (e.type === 'touchstart') {
        gestureActiveRef.current = true;
        gestureStartMsRef.current = Date.now();
        if (gestureFlushTimerRef.current !== null) {
          window.clearTimeout(gestureFlushTimerRef.current);
          gestureFlushTimerRef.current = null;
        }
      }
      if (
        e.type === 'click' &&
        (gpsStatusRef.current === 'error' || gpsStatusRef.current === 'idle') &&
        requestGpsRef.current
      ) {
        requestGpsRef.current(true);
      }
      recordUserActivity();
    }

    function handleGestureEnd(e: Event) {
      if (e && e.isTrusted === false) return;
      if (e.type === 'touchend' && (e as TouchEvent).touches && (e as TouchEvent).touches.length > 0) {
        return;
      }
      if (gestureFlushTimerRef.current !== null) {
        window.clearTimeout(gestureFlushTimerRef.current);
      }
      gestureFlushTimerRef.current = window.setTimeout(function () {
        gestureFlushTimerRef.current = null;
        gestureActiveRef.current = false;
        if (gesturePendingRef.current) {
          gesturePendingRef.current = false;
          manualPauseUntilRef.current = 0;
          lastActivityTickMsRef.current = 0;
          recordUserActivity();
        }
      }, 420);
    }

    var opts: AddEventListenerOptions = { capture: true, passive: true };
    target.addEventListener('touchstart', handleInteraction, opts);
    target.addEventListener('touchmove', handleInteraction, opts);
    target.addEventListener('touchend', handleGestureEnd, opts);
    target.addEventListener('touchcancel', handleGestureEnd, opts);
    target.addEventListener('mousedown', handleInteraction, opts);
    target.addEventListener('wheel', handleInteraction, opts);
    target.addEventListener('scroll', handleInteraction, opts);
    target.addEventListener('click', handleInteraction, opts);

    return function () {
      target.removeEventListener('touchstart', handleInteraction, true);
      target.removeEventListener('touchmove', handleInteraction, true);
      target.removeEventListener('touchend', handleGestureEnd, true);
      target.removeEventListener('touchcancel', handleGestureEnd, true);
      if (gestureFlushTimerRef.current !== null) {
        window.clearTimeout(gestureFlushTimerRef.current);
      }
      target.removeEventListener('mousedown', handleInteraction, true);
      target.removeEventListener('wheel', handleInteraction, true);
      target.removeEventListener('scroll', handleInteraction, true);
      target.removeEventListener('click', handleInteraction, true);
    };
  }, []);

  useEffect(function () {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.isTrusted === false) return;
      if (
        e.key !== 'Shift' &&
        e.key !== 'Control' &&
        e.key !== 'Alt' &&
        e.key !== 'Meta'
      ) {
        recordUserActivity();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        setActiveSlide(function (prev) {
          return prev < TOTAL_SLIDES - 1 ? prev + 1 : prev;
        });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        setActiveSlide(function (prev) {
          return prev > 0 ? prev - 1 : prev;
        });
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return function () {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(function () {
    var timerId: number | null = null;

    function scheduleNextMinute() {
      var now = Date.now();
      setNowMs(now);
      var msUntilNext = 60000 - (now % 60000) + 80;
      timerId = window.setTimeout(scheduleNextMinute, msUntilNext);
    }

    function handleVisibility() {
      if (!document.hidden) {
        if (timerId !== null) {
          window.clearTimeout(timerId);
        }
        scheduleNextMinute();
      }
    }

    var initialDelay = 60000 - (Date.now() % 60000) + 80;
    timerId = window.setTimeout(scheduleNextMinute, initialDelay);
    document.addEventListener('visibilitychange', handleVisibility);

    return function () {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(function () {
    var cancelled = false;

    function scheduleNext(ms: number) {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
      pollTimerRef.current = window.setTimeout(fetchWeather, ms);
    }

    function fetchWeather() {
      fetch('/api/weather', { cache: 'no-cache', credentials: 'same-origin' })
        .then(function (resp) {
          if (resp.status === 401) {
            props.onUnauthorized();
            return null;
          }
          if (!resp.ok) {
            throw new Error('HTTP ' + String(resp.status));
          }
          return resp.json();
        })
        .then(function (json: WeatherResponse | null) {
          if (cancelled || !json) return;

          if (import.meta.env.PROD && json.version) {
            if (deployedVersionRef.current === null) {
              deployedVersionRef.current = json.version;
            } else if (deployedVersionRef.current !== json.version) {
              writeCachedWeather(json);
              try {
                window.localStorage.removeItem(STOCKS_STORAGE_KEY);
                window.localStorage.removeItem(WORLD_STORAGE_KEY);
                window.localStorage.removeItem(NEWS_STORAGE_KEY);
              } catch (_err) {
                // Ignore storage errors
              }
              window.location.reload();
              return;
            }
          }

          setData(json);
          setNowMs(Date.now());
          setIsStale(false);
          setLoadError(null);
          writeCachedWeather(json);

          var pollMin =
            json.config && json.config.refresh && json.config.refresh.pollMinutes > 0
              ? json.config.refresh.pollMinutes
              : 10;
          scheduleNext(pollMin * 60 * 1000);
        })
        .catch(function (err) {
          if (cancelled) return;
          setIsStale(true);
          setLoadError(err && err.message ? String(err.message) : 'Network error');
          scheduleNext(60 * 1000);
        });
    }

    fetchWeather();

    return function () {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  // Sync current month's Google Calendar (.ics) events for Slide 0 Desket right-side calendar
  var todayParts = getTodayParts(nowMs);
  useEffect(
    function () {
      if (activeSlide !== DESKET_SLIDE && !preloadReady) {
        return;
      }
      var cancelled = false;

      function loadDeskCalendar() {
        var qs = '?year=' + String(todayParts.year) + '&month=' + String(todayParts.month);
        fetch('/api/calendar' + qs, { cache: 'no-cache', credentials: 'same-origin' })
          .then(function (resp) {
            return resp.ok ? resp.json() : null;
          })
          .then(function (json: CalendarResponse | null) {
            if (!cancelled && json) {
              setDeskCalData(json);
            }
          })
          .catch(function () {});
      }

      loadDeskCalendar();
      var id = window.setInterval(loadDeskCalendar, 5 * 60 * 1000);
      return function () {
        cancelled = true;
        window.clearInterval(id);
      };
    },
    [activeSlide === DESKET_SLIDE, preloadReady, todayParts.year, todayParts.month]
  );

  var rawCities = data && data.config ? data.config.cities : EMPTY_CITIES;
  var cities = useMemo(
    function () {
      if (!gpsCoords || rawCities.length <= 1) {
        return rawCities;
      }
      var bestIdx = 0;
      var bestDist = Infinity;
      for (var i = 0; i < rawCities.length; i++) {
        var coords = resolveCityCoords(rawCities[i]);
        if (!coords) {
          continue;
        }
        var dist = haversineKm(gpsCoords.lat, gpsCoords.lon, coords.lat, coords.lon);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      if (bestIdx === 0) {
        return rawCities;
      }
      var reordered: CityConfig[] = [rawCities[bestIdx]];
      for (var k = 0; k < rawCities.length; k++) {
        if (k !== bestIdx) {
          reordered.push(rawCities[k]);
        }
      }
      return reordered;
    },
    [rawCities, gpsCoords]
  );

  var fxPairs =
    data && data.config && data.config.world && data.config.world.fxPairs
      ? data.config.world.fxPairs
      : EMPTY_FX_PAIRS;
  var configUnits: TempUnit = data && data.config ? data.config.units : 'F';
  var units: TempUnit = unitOverride || configUnits;
  var timeFormat = data && data.config ? data.config.timeFormat : '12h';
  var nightMode =
    data && data.config && data.config.nightMode
      ? data.config.nightMode
      : DEFAULT_NIGHT_MODE;
  var idleResetSec =
    data &&
    data.config &&
    typeof data.config.idleResetSeconds === 'number' &&
    data.config.idleResetSeconds >= 5
      ? data.config.idleResetSeconds
      : 60;
  var defaultStockSymbol =
    data &&
    data.config &&
    data.config.stocks &&
    data.config.stocks.symbols &&
    data.config.stocks.symbols.length > 0
      ? data.config.stocks.symbols[0].symbol
      : 'GOOG';
  var defaultStockRange =
    data && data.config && data.config.stocks && data.config.stocks.defaultRange
      ? data.config.stocks.defaultRange
      : '1d';
  var dailyReloadHour =
    data && data.config && data.config.refresh
      ? data.config.refresh.dailyReloadHour
      : 3;

  var carouselCfg = data && data.config ? data.config.carousel : null;
  var configAutoRotate = carouselCfg ? carouselCfg.autoRotate : true;
  var autoRotate = configAutoRotate && !isFirstSlidePinned;
  autoRotateRef.current = autoRotate;
  var rotateIntervalSec =
    carouselCfg && carouselCfg.intervalSeconds >= 5
      ? carouselCfg.intervalSeconds
      : 15;
  var manualPauseSec =
    carouselCfg && carouselCfg.manualPauseSeconds >= 0
      ? carouselCfg.manualPauseSeconds
      : 300;
  manualPauseSecRef.current = manualPauseSec;

  var photoSlideIntervalSec =
    data &&
    data.config &&
    data.config.photos &&
    data.config.photos.slideIntervalSeconds >= 3
      ? data.config.photos.slideIntervalSeconds
      : 15;

  var enabledSlides = resolveEnabledSlides(
    data && data.config ? data.config.slides : undefined
  );
  var enabledSlideList: number[] = [];
  for (var es = 0; es < TOTAL_SLIDES; es++) {
    if (enabledSlides[es]) {
      enabledSlideList.push(es);
    }
  }
  var enabledSlidesKey = enabledSlideList.join(',');

  useEffect(
    function () {
      if (!enabledSlides[activeSlide] && enabledSlideList.length > 0) {
        setActiveSlide(enabledSlideList[0]);
      }
    },
    [activeSlide, enabledSlidesKey]
  );

  // When first screen is pinned, return to Slide 0 after idleResetSec if user browsed another slide
  useEffect(
    function () {
      if (!isFirstSlidePinned || activeSlide === DESKET_SLIDE || !enabledSlides[DESKET_SLIDE]) {
        return;
      }
      var id = window.setTimeout(function () {
        setActiveSlide(DESKET_SLIDE);
      }, idleResetSec * 1000);
      return function () {
        window.clearTimeout(id);
      };
    },
    [isFirstSlidePinned, activeSlide, idleResetSec, activityTick, enabledSlidesKey]
  );

  var rotationSchedule = resolveRotationSchedule(
    carouselCfg ? carouselCfg.schedule : undefined,
    rotateIntervalSec,
    enabledSlides
  );
  var scheduleKeyParts: string[] = [];
  for (var sk = 0; sk < rotationSchedule.length; sk++) {
    scheduleKeyParts.push(
      String(rotationSchedule[sk].slide) + ':' + String(rotationSchedule[sk].seconds)
    );
  }
  var rotationScheduleKey = scheduleKeyParts.join(',');
  var rotationScheduleRef = useRef<ResolvedRotationStep[]>(rotationSchedule);
  rotationScheduleRef.current = rotationSchedule;

  var weatherById = useMemo(
    function () {
      var map: { [id: string]: CityWeather } = {};
      if (data && data.weather) {
        for (var i = 0; i < data.weather.length; i++) {
          map[data.weather[i].cityId] = data.weather[i];
        }
      }
      return map;
    },
    [data]
  );

  var homeCity = cities.length > 0 ? cities[0] : null;
  var homeWeather = homeCity ? weatherById[homeCity.id] : undefined;
  var homeClock = getCityClock(
    nowMs,
    homeWeather ? homeWeather.utcOffsetSeconds : undefined,
    timeFormat
  );

  // Best-effort PM10 / PM2.5 fetch for the GPS Home city via Open-Meteo Air Quality
  useEffect(
    function () {
      if (!homeCity) return;
      var coords = resolveCityCoords(homeCity);
      if (!coords) return;
      var cityKey = homeCity.id;
      var cancelled = false;

      function loadAqi() {
        var url =
          'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' +
          String(coords ? coords.lat : 0) +
          '&longitude=' +
          String(coords ? coords.lon : 0) +
          '&current=pm10,pm2_5';
        fetch(url)
          .then(function (resp) {
            return resp.ok ? resp.json() : null;
          })
          .then(function (json: { current?: { pm10?: number; pm2_5?: number } } | null) {
            if (cancelled || !json || !json.current) return;
            var p10 = typeof json.current.pm10 === 'number' ? json.current.pm10 : null;
            var p25 = typeof json.current.pm2_5 === 'number' ? json.current.pm2_5 : null;
            setAqiByCity(function (prev) {
              var next: { [id: string]: AirQualityData } = {};
              var keys = Object.keys(prev);
              for (var k = 0; k < keys.length; k++) {
                next[keys[k]] = prev[keys[k]];
              }
              next[cityKey] = { pm10: p10, pm25: p25 };
              return next;
            });
          })
          .catch(function () {});
      }

      loadAqi();
      var id = window.setInterval(loadAqi, 30 * 60 * 1000);
      return function () {
        cancelled = true;
        window.clearInterval(id);
      };
    },
    [homeCity ? homeCity.id : '']
  );

  var demo = DEMO_OVERRIDE;
  var isNightQuiet = Boolean(
    !(demo && demo.disableNightQuiet) &&
      nightMode &&
      nightMode.enabled &&
      isNightQuietHours(homeClock.hour24, nightMode.startHour, nightMode.endHour)
  );

  var ambientCfg = data && data.config ? data.config.ambient : undefined;
  var ambientEnabled = !ambientCfg || ambientCfg.enabled !== false;
  ambientResumeMsRef.current =
    ambientCfg && ambientCfg.resumeAfterSeconds >= 10 ? ambientCfg.resumeAfterSeconds * 1000 : 60 * 1000;
  var ambientVisible = Boolean(
    ((ambientEnabled && isNightQuiet) || (demo && demo.forceAmbient)) && ambientWakeUntil === 0
  );
  ambientVisibleRef.current = ambientVisible;

  useEffect(
    function () {
      var schedule = rotationScheduleRef.current;
      if (!autoRotate || ambientVisible || schedule.length === 0) {
        setIsRotatePaused(false);
        setRotateTargetMs(0);
        return;
      }

      var curIdx = scheduleIdxRef.current % schedule.length;
      if (curIdx < 0) curIdx = 0;
      var matchedStep = schedule[curIdx].slide === activeSlide;
      if (!matchedStep) {
        for (var offset = 1; offset < schedule.length; offset++) {
          var candIdx = (curIdx + offset) % schedule.length;
          if (schedule[candIdx].slide === activeSlide) {
            curIdx = candIdx;
            matchedStep = true;
            break;
          }
        }
      }
      scheduleIdxRef.current = curIdx;

      var currentStepSeconds = matchedStep
        ? schedule[curIdx].seconds
        : rotateIntervalSec;
      if (schedule.length === 1 && matchedStep) {
        setIsRotatePaused(false);
        setRotateTargetMs(0);
        return;
      }
      var nextIdx = matchedStep ? (curIdx + 1) % schedule.length : curIdx;
      var timerId: number | null = null;

      function scheduleNext() {
        var now = Date.now();
        var pauseLeft = manualPauseUntilRef.current - now;
        var paused = pauseLeft > 0;
        setIsRotatePaused(paused);
        var delayMs = paused ? pauseLeft : currentStepSeconds * 1000;
        setRotateTargetMs(paused ? 0 : now + delayMs);
        timerId = window.setTimeout(function () {
          if (document.hidden || ambientVisibleRef.current) {
            scheduleNext();
            return;
          }
          if (Date.now() < manualPauseUntilRef.current) {
            scheduleNext();
            return;
          }
          setIsRotatePaused(false);
          var latestSchedule = rotationScheduleRef.current;
          var targetIdx = nextIdx % latestSchedule.length;
          scheduleIdxRef.current = targetIdx;
          setActiveSlide(latestSchedule[targetIdx].slide);
        }, delayMs);
      }

      scheduleNext();

      return function () {
        if (timerId !== null) {
          window.clearTimeout(timerId);
        }
      };
    },
    [autoRotate, ambientVisible, rotateIntervalSec, rotationScheduleKey, manualPauseSec, activeSlide, pauseBump]
  );

  var activeCity = homeCity;
  if (selectedCityId && cities.length > 0) {
    for (var j = 0; j < cities.length; j++) {
      if (cities[j].id === selectedCityId) {
        activeCity = cities[j];
        break;
      }
    }
  }
  var activeWeather = activeCity ? weatherById[activeCity.id] : undefined;
  var activeClock = getCityClock(
    nowMs,
    activeWeather ? activeWeather.utcOffsetSeconds : undefined,
    timeFormat
  );

  var homeCityId = homeCity ? homeCity.id : null;
  var prevHomeCityIdRef = useRef<string | null>(null);
  useEffect(
    function () {
      if (!homeCityId) return;
      if (prevHomeCityIdRef.current !== homeCityId) {
        setSelectedCityId(null);
        prevHomeCityIdRef.current = homeCityId;
      }
    },
    [homeCityId]
  );

  useEffect(
    function () {
      if (!selectedCityId || !homeCityId || selectedCityId === homeCityId) {
        return;
      }
      var id = window.setTimeout(function () {
        setSelectedCityId(null);
      }, idleResetSec * 1000);
      return function () {
        window.clearTimeout(id);
      };
    },
    [selectedCityId, homeCityId, idleResetSec, activityTick]
  );

  function wakeFromAmbient() {
    var until = Date.now() + ambientResumeMsRef.current;
    ambientWakeUntilRef.current = until;
    setAmbientWakeUntil(until);
  }

  useEffect(
    function () {
      if (ambientWakeUntil === 0) return;
      var timerId: number | null = null;
      function check() {
        var left = ambientWakeUntilRef.current - Date.now();
        if (left <= 0) {
          ambientWakeUntilRef.current = 0;
          setAmbientWakeUntil(0);
          return;
        }
        timerId = window.setTimeout(check, left + 50);
      }
      check();
      return function () {
        if (timerId !== null) window.clearTimeout(timerId);
      };
    },
    [ambientWakeUntil]
  );

  useEffect(
    function () {
      if (reloadTriggeredRef.current) return;
      var uptimeMs = nowMs - bootTimeRef.current;
      if (
        uptimeMs > 2 * 60 * 60 * 1000 &&
        homeClock.hour24 === dailyReloadHour &&
        homeClock.minute === 30
      ) {
        reloadTriggeredRef.current = true;
        window.location.reload();
      }
    },
    [nowMs, homeClock.hour24, homeClock.minute, dailyReloadHour]
  );

  var activeDesc = activeWeather ? describeWMO(activeWeather.weatherCode) : null;
  var sunriseMin = activeWeather
    ? parseMinutesFromHHMM(activeWeather.sunrise, 390)
    : 390;
  var sunsetMin = activeWeather
    ? parseMinutesFromHHMM(activeWeather.sunset, 1110)
    : 1110;

  var canvasMinutes =
    demo && typeof demo.minutesSinceMidnight === 'number'
      ? demo.minutesSinceMidnight
      : activeClock.minutesSinceMidnight;
  var canvasWeatherKind: WeatherKind =
    demo && demo.weatherKind
      ? demo.weatherKind
      : activeDesc
        ? activeDesc.kind
        : 'clear';
  var canvasCloudCover =
    demo && typeof demo.cloudCover === 'number'
      ? demo.cloudCover
      : activeWeather
        ? activeWeather.cloudCover
        : 20;
  var canvasWindKmh =
    demo && typeof demo.windKmh === 'number'
      ? demo.windKmh
      : activeWeather
        ? activeWeather.windKmh
        : 8;

  var dimOpacity = isNightQuiet && nightMode ? nightMode.dimOpacity : 0;
  var themeMode = getSkyThemeMode(canvasMinutes, sunriseMin, sunsetMin);
  var moonPhase = getMoonPhase(nowMs);

  var topThemeColor: string;
  if (ambientVisible) {
    topThemeColor = '#020409';
  } else if (activeSlide === DESKET_SLIDE) {
    topThemeColor = '#08090c';
  } else if (activeSlide === WEATHER_SLIDE) {
    var currentSky = computeTargetSky(
      canvasMinutes,
      sunriseMin,
      sunsetMin,
      canvasWeatherKind,
      canvasCloudCover
    );
    topThemeColor =
      '#' +
      toHex2(currentSky.top[0]) +
      toHex2(currentSky.top[1]) +
      toHex2(currentSky.top[2]);
  } else if (activeSlide === PHOTOS_SLIDE) {
    topThemeColor = '#060911';
  } else if (activeSlide === WORLD_SLIDE) {
    topThemeColor = '#091120';
  } else {
    topThemeColor = '#0b1322';
  }
  useEffect(
    function () {
      setThemeColorMeta(topThemeColor);
    },
    [topThemeColor]
  );

  function handleSelectCity(cityId: string) {
    setSelectedCityId(cityId);
  }

  function handleToggleAnim() {
    var next = !animEnabled;
    setAnimEnabled(next);
    writeStoredAnimEnabled(next);
  }

  function handleSelectStockMetric(metric: StockCardMetric) {
    setStockMetric(metric);
    writeStoredStockMetric(metric);
  }

  function handleToggleUnits() {
    var nextUnit: TempUnit = units === 'F' ? 'C' : 'F';
    setUnitOverride(nextUnit);
    writeStoredUnits(nextUnit);
  }

  function handleRefresh() {
    if (isRefreshing) return;
    setIsRefreshing(true);

    var reloaded = false;
    function triggerHardReload() {
      if (reloaded) return;
      reloaded = true;
      try {
        var search = (window.location.search || '')
          .replace(/([?&])_r=\d+(&?)/g, function (_m, p1, p2) {
            return p1 === '?' && p2 ? '?' : p2 ? p1 : '';
          })
          .replace(/\?$/, '');
        var sep = search ? '&' : '?';
        var nextUrl =
          window.location.pathname + search + sep + '_r=' + String(Date.now());
        window.location.replace(nextUrl);
      } catch (_err) {
        window.location.reload();
      }
    }

    removeStorageKeys(CACHED_DATA_KEYS);

    var tasks: Promise<unknown>[] = [];

    if ('serviceWorker' in navigator) {
      try {
        tasks.push(
          navigator.serviceWorker
            .getRegistrations()
            .then(function (regs) {
              return Promise.all(
                regs.map(function (reg) {
                  return reg.unregister();
                })
              );
            })
            .catch(function () {})
        );
      } catch (_err) {
        // Ignore SW errors
      }
    }

    if ('caches' in window) {
      try {
        tasks.push(
          window.caches
            .keys()
            .then(function (keys) {
              return Promise.all(
                keys.map(function (key) {
                  return window.caches.delete(key);
                })
              );
            })
            .catch(function () {})
        );
      } catch (_err) {
        // Ignore Cache Storage errors
      }
    }

    window.setTimeout(triggerHardReload, 1200);
    Promise.all(tasks).then(triggerHardReload, triggerHardReload);
  }

  function handleTouchStart(e: TouchEvent) {
    if (!e.touches || e.touches.length !== 1) return;
    var ignore =
      isInsideClass(e.target, 'cal-day-list') ||
      isInsideClass(e.target, 'stock-chart-wrap');
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      ignore: ignore,
    };
  }

  function handleTouchEnd(e: TouchEvent) {
    var start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore || !e.changedTouches || e.changedTouches.length === 0) {
      return;
    }
    var dx = e.changedTouches[0].clientX - start.x;
    var dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dy) < 55 || Math.abs(dy) < Math.abs(dx) * 1.3) {
      return;
    }
    var curPos = enabledSlideList.indexOf(activeSlide);
    if (curPos < 0) curPos = 0;
    if (dy < 0 && curPos < enabledSlideList.length - 1) {
      handleManualSlideSelect(enabledSlideList[curPos + 1]);
    } else if (dy > 0 && curPos > 0) {
      handleManualSlideSelect(enabledSlideList[curPos - 1]);
    }
  }

  var rootClass = 'dashboard-root';
  if (isReady) {
    rootClass += ' dashboard-ready';
  }
  if (!animEnabled) {
    rootClass += ' anim-paused';
  }

  var activePos = enabledSlideList.indexOf(activeSlide);
  if (activePos < 0) activePos = 0;
  var trackOffsetPx = -(activePos * viewportHeight);
  var isLightRail = activeSlide === WEATHER_SLIDE && themeMode === 'day';
  var isMultiCityGrid = cities.length > 4;
  var cityRows: CityConfig[][] = [];
  for (var cr = 0; cr < cities.length; cr += 4) {
    cityRows.push(cities.slice(cr, cr + 4));
  }

  var gpsBadgeText =
    rawCities.length <= 1
      ? '도시 추가 필요'
      : gpsStatus === 'denied'
        ? '위치권한 꺼짐'
        : gpsStatus === 'locating' && !gpsCoords
          ? '위치 확인중'
          : gpsStatus === 'error' && !gpsCoords
            ? '위치 재시도'
            : 'GPS';

  // --- Slide 0 (Desket First Screen) computed values ---
  var homeSunriseMin = homeWeather ? parseMinutesFromHHMM(homeWeather.sunrise, 390) : 390;
  var homeSunsetMin = homeWeather ? parseMinutesFromHHMM(homeWeather.sunset, 1110) : 1110;
  var isHomeDaytime =
    homeClock.minutesSinceMidnight >= homeSunriseMin &&
    homeClock.minutesSinceMidnight < homeSunsetMin;

  var flipPeriod = timeFormat === '24h' ? '' : homeClock.hour24 >= 12 ? 'PM' : 'AM';
  var flipHourNum =
    timeFormat === '24h'
      ? homeClock.hour24
      : homeClock.hour24 % 12 === 0
        ? 12
        : homeClock.hour24 % 12;
  var flipHourStr = pad2(flipHourNum);
  var flipMinStr = pad2(homeClock.minute);

  var deskWeatherInfo = extractDeskWeather(homeWeather, units);
  var cityAqi = homeCity ? aqiByCity[homeCity.id] : undefined;
  var pm10Val =
    deskWeatherInfo.pm10 !== null
      ? deskWeatherInfo.pm10
      : cityAqi
        ? cityAqi.pm10
        : null;
  var pm25Val =
    deskWeatherInfo.pm25 !== null
      ? deskWeatherInfo.pm25
      : cityAqi
        ? cityAqi.pm25
        : null;

  var deskCalendarCells = useMemo(
    function () {
      return buildMonthGridSunday(todayParts.year, todayParts.month, todayParts.dateKey);
    },
    [todayParts.year, todayParts.month, todayParts.dateKey]
  );

  var deskHolidaysByDate = useMemo(
    function () {
      var hMap: { [dk: string]: USHolidayInfo } = {};
      var years = [todayParts.year - 1, todayParts.year, todayParts.year + 1];
      for (var y = 0; y < years.length; y++) {
        var ym = getUSHolidaysForYear(years[y]);
        var ks = Object.keys(ym);
        for (var k = 0; k < ks.length; k++) {
          hMap[ks[k]] = ym[ks[k]];
        }
      }
      return hMap;
    },
    [todayParts.year]
  );

  var deskEventsByDate = useMemo(
    function () {
      var map: { [dk: string]: CalendarEvent[] } = {};
      var evs = deskCalData && deskCalData.events ? deskCalData.events : [];
      for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        if (!map[ev.date]) {
          map[ev.date] = [];
        }
        map[ev.date].push(ev);
      }
      return map;
    },
    [deskCalData]
  );

  var todayHoliday = deskHolidaysByDate[todayParts.dateKey];
  var todaySyncedEvents = deskEventsByDate[todayParts.dateKey] || [];

  // Smart D-Day: custom date > upcoming synced trip > upcoming Korean holiday
  var ddayInfo = useMemo(
    function () {
      var targetKey = CUSTOM_DDAY_DATE.trim();
      var title = CUSTOM_DDAY_TITLE;

      if (!targetKey) {
        var trips = deskCalData && deskCalData.upcomingTrips ? deskCalData.upcomingTrips : [];
        for (var t = 0; t < trips.length; t++) {
          if (trips[t].startDate >= todayParts.dateKey) {
            targetKey = trips[t].startDate;
            title = trips[t].displayName || trips[t].title || 'D-Day';
            break;
          }
        }
      }

      if (!targetKey) {
        var nextHol = getNextUpcomingHoliday(todayParts.dateKey, 365);
        if (nextHol) {
          targetKey = nextHol.dateKey;
          title = nextHol.title;
        }
      }

      if (!targetKey) {
        targetKey = toDateKey(todayParts.year + 1, 1, 1);
        title = '신정';
      }

      var diff = diffDateKeys(todayParts.dateKey, targetKey);
      var p = parseDateKey(targetKey);
      var dateDot = String(p.year) + '.' + pad2(p.month) + '.' + pad2(p.day);
      var badge =
        diff === 0 ? 'D-Day' : diff > 0 ? 'D-' + String(diff) : 'D+' + String(Math.abs(diff));

      return { title: title, dateLabel: dateDot, badge: badge };
    },
    [deskCalData, todayParts.dateKey, todayParts.year]
  );

  var nextMonthDate = new Date(todayParts.year, todayParts.month, 1);
  var nextMonthTitle =
    MONTHS_LONG[nextMonthDate.getMonth()] + ' ' + String(nextMonthDate.getFullYear());

  return (
    <div
      ref={rootRef}
      class={rootClass}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div
        class="carousel-track"
        style={{
          transform: 'translate3d(0, ' + String(trackOffsetPx) + 'px, 0)',
        }}
      >
        {/* Slide 0 (NEW First Screen): Desket-style Clock, Weather, AQI, D-Day & Monthly Calendar */}
        {enabledSlides[DESKET_SLIDE] ? (
        <section
          class="carousel-slide desk-first-slide"
          aria-hidden={activeSlide !== DESKET_SLIDE}
          style={{
            backgroundColor: '#08090c',
            color: '#f8fafc',
            boxSizing: 'border-box',
          }}
        >
          <main
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.22fr) minmax(0, 0.95fr)',
              gap: '20px',
              width: '100%',
              height: '100%',
              padding: '22px 68px 22px 24px',
              boxSizing: 'border-box',
            }}
          >
            {/* Left Column: Flip Clock (top) + Weather / PM / D-Day (bottom) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                minWidth: 0,
                minHeight: 0,
              }}
            >
              {/* Flip Clock */}
              <div
                aria-label="Current time"
                style={{
                  flex: '1 1 0',
                  minHeight: 0,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '16px',
                }}
              >
                {/* Hour Tile */}
                <div
                  style={{
                    position: 'relative',
                    background: '#14161b',
                    borderRadius: '22px',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {flipPeriod ? (
                    <span
                      style={{
                        position: 'absolute',
                        top: '16px',
                        left: '20px',
                        fontSize: '18px',
                        fontWeight: 800,
                        letterSpacing: '0.06em',
                        color: 'rgba(255, 255, 255, 0.82)',
                        zIndex: 2,
                      }}
                    >
                      {flipPeriod}
                    </span>
                  ) : null}
                  <span
                    style={{
                      fontSize: 'clamp(92px, 14.5vw, 172px)',
                      fontWeight: 800,
                      lineHeight: 1,
                      color: '#f1f5f9',
                      fontVariantNumeric: 'tabular-nums',
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {flipHourStr}
                  </span>
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: '50%',
                      height: '3px',
                      backgroundColor: '#08090c',
                      transform: 'translateY(-1.5px)',
                    }}
                  />
                </div>

                {/* Minute Tile */}
                <div
                  style={{
                    position: 'relative',
                    background: '#14161b',
                    borderRadius: '22px',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  <span
                    style={{
                      fontSize: 'clamp(92px, 14.5vw, 172px)',
                      fontWeight: 800,
                      lineHeight: 1,
                      color: '#f1f5f9',
                      fontVariantNumeric: 'tabular-nums',
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {flipMinStr}
                  </span>
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: '50%',
                      height: '3px',
                      backgroundColor: '#08090c',
                      transform: 'translateY(-1.5px)',
                    }}
                  />
                </div>
              </div>

              {/* Bottom Widgets: Weather Card (left) + PM & D-Day Stack (right) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.08fr 1fr',
                  gap: '14px',
                  height: '206px',
                  flexShrink: 0,
                }}
              >
                {/* Weather Card */}
                <div
                  style={{
                    background: '#14161b',
                    borderRadius: '20px',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      flex: '1 1 auto',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '8px',
                        minWidth: '72px',
                      }}
                    >
                      <DesketWeatherIcon
                        code={homeWeather ? homeWeather.weatherCode : undefined}
                        isDay={isHomeDaytime}
                      />
                      <span
                        style={{
                          fontSize: '14px',
                          fontWeight: 600,
                          color: 'rgba(255, 255, 255, 0.85)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {getKoreanWeatherLabel(
                          homeWeather ? homeWeather.weatherCode : undefined
                        )}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-end',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '2px' }}>
                        <span
                          style={{
                            fontSize: '42px',
                            fontWeight: 800,
                            lineHeight: 1,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {deskWeatherInfo.tempDisplay}
                        </span>
                        <span
                          style={{
                            fontSize: '18px',
                            fontWeight: 600,
                            color: 'rgba(255, 255, 255, 0.72)',
                            marginTop: '4px',
                          }}
                        >
                          °{units}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '20px',
                          fontWeight: 700,
                          color: 'rgba(255, 255, 255, 0.78)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {deskWeatherInfo.humidityDisplay}{' '}
                        <span style={{ fontSize: '14px', fontWeight: 500, opacity: 0.75 }}>%</span>
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      paddingTop: '8px',
                      borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                      fontSize: '12px',
                      color: 'rgba(255, 255, 255, 0.55)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={handleManualGpsRefresh}
                      title="현재 GPS 위치 갱신"
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'rgba(255, 255, 255, 0.72)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span>{homeCity ? homeCity.name : 'Glance'}</span>
                      <span style={{ opacity: 0.7 }}>· {gpsBadgeText}</span>
                    </button>
                    <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {pad2(todayParts.month)}-{pad2(todayParts.day)} {pad2(homeClock.hour24)}:
                      {pad2(homeClock.minute)}
                    </span>
                  </div>
                </div>

                {/* Right Stack: PM10/PM2.5 Gauges + D-Day */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateRows: '1.15fr 0.85fr',
                    gap: '12px',
                  }}
                >
                  {/* PM10 & PM2.5 Card */}
                  <div
                    style={{
                      background: '#14161b',
                      borderRadius: '18px',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-around',
                    }}
                  >
                    <PmArcGauge label="PM10" value={pm10Val} isPm25={false} />
                    <PmArcGauge label="PM2.5" value={pm25Val} isPm25={true} />
                  </div>

                  {/* D-Day Card */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={function () {
                      handleManualSlideSelect(CALENDAR_SLIDE);
                    }}
                    title="탭하여 전체 캘린더 보기"
                    style={{
                      background: '#14161b',
                      borderRadius: '18px',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                      padding: '12px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: '13px',
                          fontWeight: 700,
                          color: 'rgba(255, 255, 255, 0.85)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {ddayInfo.title}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          color: 'rgba(255, 255, 255, 0.36)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {ddayInfo.dateLabel}
                      </span>
                    </div>
                    <strong
                      style={{
                        fontSize: '26px',
                        fontWeight: 800,
                        color: '#f8fafc',
                        fontVariantNumeric: 'tabular-nums',
                        letterSpacing: '-0.02em',
                        whiteSpace: 'nowrap',
                        marginLeft: '8px',
                      }}
                    >
                      {ddayInfo.badge}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Clean Desket-style Monthly Calendar + Today's Schedule */}
            <aside
              aria-label="Monthly calendar"
              onClick={function () {
                handleManualSlideSelect(CALENDAR_SLIDE);
              }}
              title="탭하여 전체 캘린더 열기"
              style={{
                background: '#111318',
                borderRadius: '22px',
                border: '1px solid rgba(255, 255, 255, 0.06)',
                padding: '22px 24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                minWidth: 0,
                minHeight: 0,
                cursor: 'pointer',
              }}
            >
              {/* Month Title, Pin First Screen Toggle & Refresh */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '12px',
                }}
              >
                <div
                  style={{
                    fontSize: '22px',
                    fontWeight: 700,
                    color: '#f1f5f9',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {MONTHS_LONG[todayParts.month - 1]} {todayParts.year}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  <button
                    type="button"
                    aria-pressed={isFirstSlidePinned}
                    onClick={function (e: MouseEvent) {
                      e.stopPropagation();
                      handleTogglePinFirstSlide();
                    }}
                    title={
                      isFirstSlidePinned
                        ? '첫 화면 고정 해제 (자동 순환 다시 켜기)'
                        : '첫 화면 고정 (자동 순환 멈추기)'
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: isFirstSlidePinned
                        ? 'rgba(249, 115, 22, 0.18)'
                        : 'rgba(255, 255, 255, 0.06)',
                      border: isFirstSlidePinned
                        ? '1px solid rgba(249, 115, 22, 0.65)'
                        : '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: '999px',
                      color: isFirstSlidePinned ? '#fb923c' : 'rgba(255, 255, 255, 0.74)',
                      fontSize: '12px',
                      fontWeight: 700,
                      padding: '4px 10px',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill={isFirstSlidePinned ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      stroke-width="2.1"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <line x1="12" y1="17" x2="12" y2="22" />
                      <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
                    </svg>
                    <span>{isFirstSlidePinned ? '고정됨' : '화면 고정'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={function (e: MouseEvent) {
                      e.stopPropagation();
                      handleRefresh();
                    }}
                    title="새로고침"
                    style={{
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '999px',
                      color: 'rgba(255, 255, 255, 0.7)',
                      fontSize: '12px',
                      padding: '4px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    ↻
                  </button>
                </div>
              </div>

              {/* Weekdays Header (S M T W T F S) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, 1fr)',
                  textAlign: 'center',
                  marginBottom: '8px',
                }}
              >
                {DESKET_WEEKDAYS_SUN.map(function (wd, idx) {
                  var wdColor =
                    idx === 0
                      ? '#f97316'
                      : idx === 6
                        ? 'rgba(148, 163, 184, 0.85)'
                        : 'rgba(148, 163, 184, 0.6)';
                  return (
                    <div
                      key={String(idx)}
                      style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: wdColor,
                        padding: '4px 0',
                      }}
                    >
                      {wd}
                    </div>
                  );
                })}
              </div>

              {/* 6-Week Date Grid */}
              <div
                style={{
                  flex: '1 1 auto',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, 1fr)',
                  gridTemplateRows: 'repeat(6, 1fr)',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: '2px',
                }}
              >
                {deskCalendarCells.map(function (cell) {
                  var hol = deskHolidaysByDate[cell.dateKey];
                  var isHolidayOff = Boolean(hol && hol.isDayOff);
                  var dayEvents = deskEventsByDate[cell.dateKey] || [];
                  var hasEvents = dayEvents.length > 0;

                  var numColor = '#e2e8f0';
                  if (!cell.inCurrentMonth) {
                    numColor = 'rgba(255, 255, 255, 0.16)';
                  } else if (isHolidayOff || cell.weekday === 0) {
                    numColor = '#f97316';
                  } else if (cell.weekday === 6) {
                    numColor = '#94a3b8';
                  }

                  return (
                    <div
                      key={cell.dateKey}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        height: '100%',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '36px',
                          height: '36px',
                          borderRadius: '10px',
                          border: cell.isToday
                            ? '2px solid rgba(255, 255, 255, 0.9)'
                            : '2px solid transparent',
                          fontSize: '18px',
                          fontWeight: cell.isToday ? 800 : 700,
                          color: numColor,
                          fontVariantNumeric: 'tabular-nums',
                          boxSizing: 'border-box',
                        }}
                      >
                        {cell.day}
                      </span>
                      {hasEvents && cell.inCurrentMonth ? (
                        <span
                          aria-hidden="true"
                          style={{
                            width: '4px',
                            height: '4px',
                            borderRadius: '999px',
                            backgroundColor: dayEvents[0].color || '#38bdf8',
                            marginTop: '1px',
                          }}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Footer: Today's Synced Events or Next Month Label */}
              <div
                style={{
                  marginTop: '12px',
                  paddingTop: '12px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                {todayHoliday ? (
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#f97316',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    • {todayHoliday.title}
                  </div>
                ) : null}

                {todaySyncedEvents.slice(0, 2).map(function (ev) {
                  return (
                    <div
                      key={ev.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '13px',
                        color: 'rgba(255, 255, 255, 0.82)',
                        overflow: 'hidden',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: '999px',
                          backgroundColor: ev.color || '#38bdf8',
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {ev.allDay ? '종일' : ev.startTime || ''} {ev.title}
                      </span>
                    </div>
                  );
                })}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '16px',
                    fontWeight: 600,
                    color: 'rgba(255, 255, 255, 0.34)',
                    marginTop: todayHoliday || todaySyncedEvents.length > 0 ? '2px' : '0',
                  }}
                >
                  <span>{nextMonthTitle}</span>
                  <span style={{ fontSize: '12px' }}>전체 일정 ›</span>
                </div>
              </div>
            </aside>
          </main>
        </section>
        ) : null}

        {/* Slide 1 (Original First Screen Preserved): Weather Dashboard */}
        {enabledSlides[WEATHER_SLIDE] ? (
        <section
          class={
            'carousel-slide weather-slide theme-' +
            themeMode +
            (isMultiCityGrid ? ' weather-slide-multi' : '')
          }
          aria-hidden={activeSlide !== WEATHER_SLIDE}
        >
          <AtmosphereCanvas
            minutesSinceMidnight={canvasMinutes}
            sunriseMinutes={sunriseMin}
            sunsetMinutes={sunsetMin}
            weatherKind={canvasWeatherKind}
            cloudCover={canvasCloudCover}
            windKmh={canvasWindKmh}
            moonPhase={moonPhase}
            isNightQuiet={isNightQuiet}
            animated={animEnabled && activeSlide === WEATHER_SLIDE && !ambientVisible}
          />

          <main class="dashboard-content">
            {activeCity ? (
              <div class="active-stage" key={activeCity.id}>
                <HeroSpotlight
                  city={activeCity}
                  weather={activeWeather}
                  clock={activeClock}
                  units={units}
                  timeFormat={timeFormat}
                  isStale={isStale}
                  controls={
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={handleManualGpsRefresh}
                        title="현재 GPS 위치로 가장 가까운 도시 찾기"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '5px 10px',
                          borderRadius: '999px',
                          border:
                            gpsStatus === 'denied' || rawCities.length <= 1
                              ? '1px solid rgba(251, 191, 36, 0.55)'
                              : '1px solid rgba(255, 255, 255, 0.24)',
                          background: 'rgba(15, 23, 42, 0.36)',
                          color: '#ffffff',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        <span aria-hidden="true">📍</span>
                        <span>{gpsBadgeText}</span>
                      </button>
                      <TopControls
                        animEnabled={animEnabled}
                        units={units}
                        isRefreshing={isRefreshing}
                        onToggleAnim={handleToggleAnim}
                        onToggleUnits={handleToggleUnits}
                        onRefresh={handleRefresh}
                      />
                    </div>
                  }
                />
                <InsightsBand
                  weather={activeWeather}
                  units={units}
                />
              </div>
            ) : (
              <div class="boot-state">
                <div class="boot-title">Glance</div>
                <div class="boot-sub">
                  {loadError
                    ? 'Waiting for connection (' + loadError + ')…'
                    : 'Loading atmospheric data…'}
                </div>
              </div>
            )}

            {cityRows.length > 0 ? (
              <section class="cities-grid" aria-label="Cities">
                {cityRows.map(function (rowCities, rowIdx) {
                  var rowClass =
                    cities.length >= 4
                      ? 'cities-row cities-row-compact'
                      : 'cities-row';
                  if (rowIdx > 0) {
                    rowClass += ' cities-row-next';
                  }
                  return (
                    <div class={rowClass} key={'city-row-' + String(rowIdx)}>
                      {rowCities.map(function (city, colIdx) {
                        var globalIdx = rowIdx * 4 + colIdx;
                        var cityWeather = weatherById[city.id];
                        var cityClock = getCityClock(
                          nowMs,
                          cityWeather ? cityWeather.utcOffsetSeconds : undefined,
                          timeFormat
                        );
                        var isSelected = Boolean(
                          activeCity && activeCity.id === city.id
                        );
                        return (
                          <CityCard
                            key={city.id}
                            city={city}
                            weather={cityWeather}
                            clock={cityClock}
                            homeDaySerial={homeClock.daySerial}
                            homeOffsetSeconds={
                              homeWeather ? homeWeather.utcOffsetSeconds : 0
                            }
                            units={units}
                            isHome={globalIdx === 0}
                            isSelected={isSelected}
                            compact={cities.length >= 4}
                            onSelect={handleSelectCity}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </section>
            ) : null}
          </main>
        </section>
        ) : null}

        {/* Slide 2: Stocks Dashboard */}
        {enabledSlides[STOCKS_SLIDE] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== STOCKS_SLIDE}>
          <StocksDashboard
            isActive={activeSlide === STOCKS_SLIDE && !ambientVisible}
            preload={preloadReady && !ambientVisible}
            timeFormat={timeFormat}
            cardMetric={stockMetric}
            defaultSymbol={defaultStockSymbol}
            defaultRange={defaultStockRange}
            idleResetSeconds={idleResetSec}
            activityTick={activityTick}
            onUnauthorized={props.onUnauthorized}
            controls={
              <TopControls
                isRefreshing={isRefreshing}
                showAnim={false}
                showUnits={false}
                stockMetric={stockMetric}
                onSelectStockMetric={handleSelectStockMetric}
                onRefresh={handleRefresh}
              />
            }
          />
        </section>
        ) : null}

        {/* Slide 3: Calendar Dashboard */}
        {enabledSlides[CALENDAR_SLIDE] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== CALENDAR_SLIDE}>
          <CalendarDashboard
            isActive={activeSlide === CALENDAR_SLIDE && !ambientVisible}
            preload={preloadReady && !ambientVisible}
            nowMs={nowMs}
            timeFormat={timeFormat}
            tripCountdownDays={
              data && data.config && data.config.calendar
                ? data.config.calendar.tripCountdownDays
                : undefined
            }
            holidayCountdownDays={
              data && data.config && data.config.calendar
                ? data.config.calendar.holidayCountdownDays
                : undefined
            }
            idleResetSeconds={idleResetSec}
            activityTick={activityTick}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            onUnauthorized={props.onUnauthorized}
          />
        </section>
        ) : null}

        {/* Slide 4: World Day/Night Map & FX */}
        {enabledSlides[WORLD_SLIDE] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== WORLD_SLIDE}>
          <WorldDashboard
            isActive={activeSlide === WORLD_SLIDE && !ambientVisible}
            preload={preloadReady && !ambientVisible}
            cities={cities}
            fxPairs={fxPairs}
            weatherById={weatherById}
            nowMs={nowMs}
            units={units}
            timeFormat={timeFormat}
            moonPhase={moonPhase}
            idleResetSeconds={idleResetSec}
            activityTick={activityTick}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            onUnauthorized={props.onUnauthorized}
          />
        </section>
        ) : null}

        {/* Slide 5: Headlines (configurable RSS feeds) */}
        {enabledSlides[NEWS_SLIDE] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== NEWS_SLIDE}>
          <NewsDashboard
            isActive={activeSlide === NEWS_SLIDE && !ambientVisible}
            preload={preloadReady && !ambientVisible}
            nowMs={nowMs}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            onUnauthorized={props.onUnauthorized}
          />
        </section>
        ) : null}

        {/* Slide 6: Photos Frame */}
        {enabledSlides[PHOTOS_SLIDE] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== PHOTOS_SLIDE}>
          <PhotosDashboard
            isActive={activeSlide === PHOTOS_SLIDE && !ambientVisible}
            preload={preloadReady && !ambientVisible}
            slideIntervalSeconds={photoSlideIntervalSec}
            holidayThemes={
              data && data.config && data.config.photos
                ? data.config.photos.holidayThemes
                : undefined
            }
            nowMs={nowMs}
            units={units}
            timeFormat={timeFormat}
            homeWeather={cities.length > 0 ? weatherById[cities[0].id] : undefined}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            onUnauthorized={props.onUnauthorized}
          />
        </section>
        ) : null}
      </div>

      {/* Vertical side rail dashboard switcher + minimalist auto-rotate countdown pill */}
      {enabledSlideList.length > 1 ? (
      <div class="carousel-rail-wrap">
        <nav
          class={
            isLightRail
              ? 'carousel-rail carousel-rail-light'
              : activeSlide === PHOTOS_SLIDE
                ? 'carousel-rail carousel-rail-photos'
                : 'carousel-rail'
          }
          aria-label="Switch dashboard"
        >
        {enabledSlides[DESKET_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === DESKET_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(DESKET_SLIDE);
          }}
          title={
            activeSlide === DESKET_SLIDE && isFirstSlidePinned
              ? 'Desket Clock (pinned)'
              : activeSlide === DESKET_SLIDE && isRotatePaused
                ? 'Desket Clock (auto-rotate paused)'
                : 'Desket Clock & Calendar'
          }
          aria-label="Desket Clock and Calendar"
          aria-current={activeSlide === DESKET_SLIDE ? 'page' : undefined}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <polyline points="12 7 12 12 15.5 14" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[WEATHER_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === WEATHER_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(WEATHER_SLIDE);
          }}
          title={
            activeSlide === WEATHER_SLIDE && isRotatePaused
              ? 'Weather (auto-rotate paused)'
              : 'Weather dashboard'
          }
          aria-label="Weather dashboard"
          aria-current={activeSlide === WEATHER_SLIDE ? 'page' : undefined}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <path d="M12 3v2" />
            <path d="M5.6 5.6l1.4 1.4" />
            <path d="M18.4 5.6l-1.4 1.4" />
            <path d="M8.5 11.5a4 4 0 0 1 7.4-1.5" />
            <path d="M6.5 19h11a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.2 11a3.5 3.5 0 0 0-1.7 8z" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[STOCKS_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === STOCKS_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(STOCKS_SLIDE);
          }}
          title={
            activeSlide === STOCKS_SLIDE && isRotatePaused
              ? 'Stocks (auto-rotate paused)'
              : 'Stocks dashboard'
          }
          aria-label="Stocks dashboard"
          aria-current={activeSlide === STOCKS_SLIDE ? 'page' : undefined}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.1"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
            <polyline points="16 7 22 7 22 13" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[CALENDAR_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === CALENDAR_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(CALENDAR_SLIDE);
          }}
          title={
            activeSlide === CALENDAR_SLIDE && isRotatePaused
              ? 'Calendar (auto-rotate paused)'
              : 'Calendar dashboard'
          }
          aria-label="Calendar dashboard"
          aria-current={activeSlide === CALENDAR_SLIDE ? 'page' : undefined}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[WORLD_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === WORLD_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(WORLD_SLIDE);
          }}
          title={
            activeSlide === WORLD_SLIDE && isRotatePaused
              ? 'World Map (auto-rotate paused)'
              : 'World Map dashboard'
          }
          aria-label="World Map dashboard"
          aria-current={activeSlide === WORLD_SLIDE ? 'page' : undefined}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <line x1="2.5" y1="12" x2="21.5" y2="12" />
            <path d="M12 2.5a14 14 0 0 1 0 19" />
            <path d="M12 2.5a14 14 0 0 0 0 19" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[NEWS_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === NEWS_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(NEWS_SLIDE);
          }}
          title={
            activeSlide === NEWS_SLIDE && isRotatePaused
              ? 'Headlines (auto-rotate paused)'
              : 'Headlines dashboard'
          }
          aria-label="Headlines dashboard"
          aria-current={activeSlide === NEWS_SLIDE ? 'page' : undefined}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <path d="M4 5.5h13a1 1 0 0 1 1 1V18a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5.5z" />
            <path d="M18 9h1.5a.5.5 0 0 1 .5.5V18a2 2 0 0 1-2 2" />
            <path d="M7.5 9h7M7.5 12.5h7M7.5 16h4" />
          </svg>
        </button>
        ) : null}

        {enabledSlides[PHOTOS_SLIDE] ? (
        <button
          type="button"
          class={
            activeSlide === PHOTOS_SLIDE
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(PHOTOS_SLIDE);
          }}
          title={
            activeSlide === PHOTOS_SLIDE && isRotatePaused
              ? 'Photos (auto-rotate paused)'
              : 'Photos dashboard'
          }
          aria-label="Photos dashboard"
          aria-current={activeSlide === PHOTOS_SLIDE ? 'page' : undefined}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="ctrl-svg"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <circle cx="8.5" cy="9.5" r="1.5" />
            <path d="M21 15.5l-5-5L5 20" />
          </svg>
        </button>
        ) : null}
        </nav>

        <RotateCountdown
          targetMs={rotateTargetMs}
          visible={autoRotate && !ambientVisible}
          paused={isRotatePaused}
          light={isLightRail}
          photos={activeSlide === PHOTOS_SLIDE}
        />
      </div>
      ) : null}

      {ambientVisible ? (
        <AmbientScreen
          clock={homeClock}
          cityName={homeCity ? homeCity.name : ''}
          weather={homeWeather}
          units={units}
          timeFormat={timeFormat}
          onWake={wakeFromAmbient}
        />
      ) : null}

      <div
        class="night-veil"
        style={{ opacity: ambientVisible ? 0 : dimOpacity }}
        aria-hidden="true"
      />
    </div>
  );
}
