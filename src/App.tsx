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

// Desket-style Slide 0 D-Day config (change to your target date)
var DDAY_TARGET_KEY = '2027-01-01';
var DDAY_TITLE = 'D-Day';

interface GpsCoords {
  lat: number;
  lon: number;
}

type GpsStatus = 'idle' | 'locating' | 'ok' | 'denied' | 'error';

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

function calcDdayLabel(targetKey: string, nowMs: number): string {
  var parts = targetKey.split('-');
  var ty = parseInt(parts[0], 10);
  var tm = (parseInt(parts[1], 10) || 1) - 1;
  var td = parseInt(parts[2], 10) || 1;
  var today = new Date(nowMs);
  var utcToday = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  var utcTarget = Date.UTC(ty, tm, td);
  var diffDays = Math.round((utcTarget - utcToday) / 86400000);
  if (diffDays === 0) return 'D-Day';
  if (diffDays > 0) return 'D-' + String(diffDays);
  return 'D+' + String(Math.abs(diffDays));
}

function extractFlipParts(clock: unknown): { period: string; hour: string; minute: string } {
  var c = (clock || {}) as {
    period?: string;
    ampm?: string;
    hour?: string | number;
    hour12?: string | number;
    hour24?: string | number;
    minute?: string | number;
    formatted?: string;
  };
  var period = c.period || c.ampm || '';
  var hourStr =
    c.hour12 !== undefined
      ? String(c.hour12)
      : c.hour !== undefined
        ? String(c.hour)
        : c.hour24 !== undefined
          ? String(c.hour24)
          : '';
  var minStr = c.minute !== undefined ? String(c.minute) : '';
  if ((!hourStr || !minStr) && c.formatted) {
    var m = c.formatted.match(/(\d{1,2}):(\d{2})/);
    if (m) {
      hourStr = m[1];
      minStr = m[2];
    }
  }
  if (hourStr.length === 1) hourStr = '0' + hourStr;
  if (minStr.length === 1) minStr = '0' + minStr;
  return {
    period: period,
    hour: hourStr || '--',
    minute: minStr || '--',
  };
}

function extractWeatherMetrics(weather: CityWeather | undefined): {
  temp: number | null;
  humidity: number | null;
  pm10: number | null;
  pm25: number | null;
} {
  if (!weather) return { temp: null, humidity: null, pm10: null, pm25: null };
  var w = weather as unknown as {
    temp?: number;
    temperature?: number;
    tempC?: number;
    humidity?: number;
    relativeHumidity?: number;
    pm10?: number;
    pm2_5?: number;
    pm25?: number;
  };
  var temp =
    typeof w.temp === 'number'
      ? w.temp
      : typeof w.temperature === 'number'
        ? w.temperature
        : typeof w.tempC === 'number'
          ? w.tempC
          : null;
  var humidity =
    typeof w.humidity === 'number'
      ? w.humidity
      : typeof w.relativeHumidity === 'number'
        ? w.relativeHumidity
        : null;
  var pm10 = typeof w.pm10 === 'number' ? w.pm10 : null;
  var pm25 =
    typeof w.pm2_5 === 'number'
      ? w.pm2_5
      : typeof w.pm25 === 'number'
        ? w.pm25
        : null;
  return { temp: temp, humidity: humidity, pm10: pm10, pm25: pm25 };
}

interface ResolvedRotationStep {
  slide: number;
  seconds: number;
}

var DEFAULT_ROTATION_SCHEDULE: ResolvedRotationStep[] = [
  { slide: PHOTOS_SLIDE, seconds: 60 }, // photos
  { slide: 0, seconds: 15 }, // weather / desket home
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

  var _slideState = useState<number>(function () {
    return readStoredActiveSlide();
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

  // High-accuracy GPS + continuous watchPosition with automatic indoor fallback
  useEffect(function () {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('error');
      return;
    }
    var cancelled = false;
    var watchId: number | null = null;
    var pollId: number | null = null;
    var inFlight = false;

    function applyPosition(pos: { coords?: { latitude: number; longitude: number } }) {
      if (cancelled || !pos || !pos.coords) return;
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
      if (gpsStatusRef.current !== 'ok') {
        setGpsStatus('locating');
      }
      try {
        navigator.geolocation.getCurrentPosition(
          applyPosition,
          function (err: { code?: number }) {
            if (cancelled) return;
            if (err && err.code === 1) {
              inFlight = false;
              setGpsStatus('denied');
              return;
            }
            try {
              navigator.geolocation.getCurrentPosition(
                applyPosition,
                function (err2: { code?: number }) {
                  if (cancelled) return;
                  inFlight = false;
                  setGpsStatus(err2 && err2.code === 1 ? 'denied' : 'error');
                },
                {
                  enableHighAccuracy: false,
                  maximumAge: forceFresh ? 0 : 60 * 1000,
                  timeout: 10000,
                }
              );
            } catch (_err2) {
              inFlight = false;
              setGpsStatus('error');
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: forceFresh ? 0 : 30 * 1000,
            timeout: 15000,
          }
        );
      } catch (_err) {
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
  var autoRotate = carouselCfg ? carouselCfg.autoRotate : true;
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
  } else if (activeSlide === 0) {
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
  } else if (activeSlide === 3) {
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
  var isLightRail = activeSlide === 0 && themeMode === 'day';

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

  var flipClock = extractFlipParts(activeClock);
  var metrics = extractWeatherMetrics(activeWeather);
  var ddayLabel = calcDdayLabel(DDAY_TARGET_KEY, nowMs);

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
        {/* Slide 0: Desket-style Home (Flip Clock + Weather/AQI/D-Day + Calendar) */}
        {enabledSlides[0] ? (
        <section
          class={'carousel-slide weather-slide desk-home-slide theme-' + themeMode}
          aria-hidden={activeSlide !== 0}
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
            animated={animEnabled && activeSlide === 0 && !ambientVisible}
          />

          <main
            class="dashboard-content desk-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)',
              gap: '20px',
              alignItems: 'stretch',
              height: '100%',
              padding: '18px 24px',
              boxSizing: 'border-box',
            }}
          >
            <div
              class="desk-left"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '16px',
                minWidth: 0,
              }}
            >
              <div
                class="desk-flip-clock"
                aria-label="Current time"
                style={{
                  position: 'relative',
                  flex: '1 1 auto',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '14px',
                  background: 'rgba(10, 15, 25, 0.58)',
                  borderRadius: '20px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  padding: '18px',
                }}
              >
                {flipClock.period ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: '14px',
                      left: '18px',
                      fontSize: '13px',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      color: 'rgba(255, 255, 255, 0.72)',
                    }}
                  >
                    {flipClock.period}
                  </span>
                ) : null}

                <div
                  style={{
                    position: 'absolute',
                    top: '12px',
                    right: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    zIndex: 2,
                  }}
                >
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
                      background: 'rgba(15, 23, 42, 0.45)',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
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

                {(['hour', 'minute'] as const).map(function (part) {
                  var val = part === 'hour' ? flipClock.hour : flipClock.minute;
                  return (
                    <div
                      key={part}
                      style={{
                        position: 'relative',
                        flex: '1 1 0',
                        maxWidth: '220px',
                        height: '100%',
                        maxHeight: '280px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'rgba(255, 255, 255, 0.06)',
                        borderRadius: '16px',
                        color: '#ffffff',
                        fontSize: 'clamp(76px, 13vw, 156px)',
                        fontWeight: 700,
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                        overflow: 'hidden',
                      }}
                    >
                      <span>{val}</span>
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: '50%',
                          height: '2px',
                          background: 'rgba(0, 0, 0, 0.45)',
                          transform: 'translateY(-1px)',
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              <div
                class="desk-bottom-widgets"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.25fr 1fr',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    background: 'rgba(10, 15, 25, 0.58)',
                    borderRadius: '16px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    padding: '14px 16px',
                    color: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px' }}>
                    <span style={{ fontSize: '36px', fontWeight: 700, lineHeight: 1 }}>
                      {metrics.temp !== null
                        ? String(Math.round(metrics.temp)) + '°' + units
                        : '--°'}
                    </span>
                    <span style={{ fontSize: '16px', opacity: 0.85 }}>
                      {metrics.humidity !== null ? String(Math.round(metrics.humidity)) + '%' : '--%'}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '13px',
                      opacity: 0.8,
                    }}
                  >
                    <span>{activeCity ? activeCity.name : 'Glance'}</span>
                    <span>
                      {activeDesc ? activeDesc.label : isStale || loadError ? 'Offline' : ''}
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateRows: '1fr 1fr',
                    gap: '10px',
                  }}
                >
                  <div
                    style={{
                      background: 'rgba(10, 15, 25, 0.58)',
                      borderRadius: '14px',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      padding: '10px 14px',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '13px',
                      fontWeight: 600,
                    }}
                  >
                    <span>PM10 {metrics.pm10 !== null ? Math.round(metrics.pm10) : '--'}</span>
                    <span>PM2.5 {metrics.pm25 !== null ? Math.round(metrics.pm25) : '--'}</span>
                  </div>

                  <div
                    style={{
                      background: 'rgba(10, 15, 25, 0.58)',
                      borderRadius: '14px',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      padding: '10px 14px',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ fontSize: '13px', opacity: 0.8 }}>{DDAY_TITLE}</span>
                    <strong style={{ fontSize: '20px', fontVariantNumeric: 'tabular-nums' }}>
                      {ddayLabel}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <aside
              class="desk-right"
              aria-label="Calendar preview"
              style={{
                background: 'rgba(10, 15, 25, 0.58)',
                borderRadius: '20px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                overflow: 'hidden',
                minWidth: 0,
              }}
            >
              <CalendarDashboard
                isActive={activeSlide === 0 && !ambientVisible}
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
            </aside>
          </main>
        </section>
        ) : null}

        {/* Slide 1: Stocks Dashboard */}
        {enabledSlides[1] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== 1}>
          <StocksDashboard
            isActive={activeSlide === 1 && !ambientVisible}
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
        {/* Slide 2: Calendar Dashboard */}
        {enabledSlides[2] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== 2}>
          <CalendarDashboard
            isActive={activeSlide === 2 && !ambientVisible}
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
        {/* Slide 3: World Day/Night Map & FX */}
        {enabledSlides[3] ? (
        <section class="carousel-slide" aria-hidden={activeSlide !== 3}>
          <WorldDashboard
            isActive={activeSlide === 3 && !ambientVisible}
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
        {/* Slide 4: Headlines (configurable RSS feeds) */}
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
        {/* Slide 5: Photos Frame */}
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
        {enabledSlides[0] ? (
        <button
          type="button"
          class={
            activeSlide === 0
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(0);
          }}
          title={
            activeSlide === 0 && isRotatePaused
              ? 'Weather (auto-rotate paused)'
              : 'Weather dashboard'
          }
          aria-label="Weather dashboard"
          aria-current={activeSlide === 0 ? 'page' : undefined}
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

        {enabledSlides[1] ? (
        <button
          type="button"
          class={
            activeSlide === 1
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(1);
          }}
          title={
            activeSlide === 1 && isRotatePaused
              ? 'Stocks (auto-rotate paused)'
              : 'Stocks dashboard'
          }
          aria-label="Stocks dashboard"
          aria-current={activeSlide === 1 ? 'page' : undefined}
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

        {enabledSlides[2] ? (
        <button
          type="button"
          class={
            activeSlide === 2
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(2);
          }}
          title={
            activeSlide === 2 && isRotatePaused
              ? 'Calendar (auto-rotate paused)'
              : 'Calendar dashboard'
          }
          aria-label="Calendar dashboard"
          aria-current={activeSlide === 2 ? 'page' : undefined}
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

        {enabledSlides[3] ? (
        <button
          type="button"
          class={
            activeSlide === 3
              ? isRotatePaused
                ? 'rail-btn rail-btn-active rail-btn-paused'
                : 'rail-btn rail-btn-active'
              : 'rail-btn'
          }
          onClick={function () {
            handleManualSlideSelect(3);
          }}
          title={
            activeSlide === 3 && isRotatePaused
              ? 'World Map (auto-rotate paused)'
              : 'World Map dashboard'
          }
          aria-label="World Map dashboard"
          aria-current={activeSlide === 3 ? 'page' : undefined}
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
