export interface ReportLocaleStrings {
  langCode: string;
  bcp47: string;
  rtl?: boolean;
  titlePrefix: string;
  reportTitle: string;
  patientLabel: string;
  defaultPatient: string;
  periodLabel: string;
  daysUnit: string;
  targetLabel: string;
  latestReadingLabel: string;
  generatedLabel: string;
  coverageLabel: string;
  timezoneLabel: string;
  activeTrackingOf: string;
  noReadingsMsg: string;
  // KPI cards
  avgGlucose: string;
  timeWeightedHint: string;
  estimatedA1c: string;
  gmiShortDataHint: string;
  gmiStandardHint: string;
  variabilityCv: string;
  cvStable: string;
  cvVariable: string;
  sdHint: string;
  lowestReading: string;
  highestReading: string;
  // Section 1: TIR
  sec1Title: string;
  readingsWord: string;
  daysWord: string;
  urgentLow: string;
  low: string;
  normal: string;
  high: string;
  urgentHigh: string;
  hrShort: string;
  minShort: string;
  perDay: string;
  stdRefLabel: string;
  hypoLabel: string;
  hypoTarget: string;
  severeHypoLabel: string;
  severeHypoTarget: string;
  // Section 2: Patterns
  sec2Title: string;
  nightVsDayTitle: string;
  nightWord: string;
  dayWord: string;
  noDataWord: string;
  inTargetWord: string;
  highLowSlotTitle: string;
  highestWord: string;
  lowestWord: string;
  hypoSafetyTitle: string;
  hyperSummaryTitle: string;
  totalWord: string;
  eventsWord: string;
  urgentWord: string;
  longestWord: string;
  // Section 3: AGP
  sec3Title: string;
  phaseNight: string;
  phaseMorning: string;
  phaseAfternoon: string;
  phaseEvening: string;
  targetRangeSvgLabel: string;
  stdUpperSvgLabel: string;
  singleDayCurveLabel: string;
  singleDayNote: string;
  medianLegend: string;
  iqrLegend: string;
  p1090Legend: string;
  patientTargetLegend: string;
  // Section 4: Daily Mini Curves
  sec4Title: string;
  avgShort: string;
  tirShort: string;
  // Section 5: Skala table
  sec5Title: string;
  colDate: string;
  slots: [string, string, string, string, string, string, string];
  slotsShortHtml: [string, string, string, string, string, string, string];
  colDayAvgHtml: string;
  colMinMax: string;
  colInRangeHtml: string;
  periodAvgRow: string;
  // Section 6: Episodes
  sec6Title: string;
  lowEventsWord: string;
  highEventsWord: string;
  noOutOfRangeMsg: string;
  colTimeRange: string;
  colPeriod: string;
  colDuration: string;
  colCategory: string;
  colExtremeVal: string;
  colCount: string;
  maxEpisodesNote: string;
  // Notes & Footer
  doctorNotesTitle: string;
  methodologyLabel: string;
  methodologyText: string;
  thresholdsLabel: string;
  disclaimerText: string;
  // Trend labels (1=Down, 2=DownRight, 3=Flat, 4=UpRight, 5=Up)
  trends: Record<1 | 2 | 3 | 4 | 5, string>;
  // Live Web Hero & Toolbar
  liveKicker: string;
  liveDelayed15: string;
  liveDelayed30: string;
  liveWaiting: string;
  liveDeltaPending: string;
  liveDeltaPrefix: string;
  liveNoData: string;
  liveLastReading: string;
  liveAutoRefresh: string;
  liveAutoPaused: string;
  liveRefreshNow: string;
  liveRefreshing: string;
  livePause: string;
  liveResume: string;
  liveNewDataMsg: string;
  liveReloadReport: string;
  liveStatusUrgentLow: string;
  liveStatusLow: string;
  liveStatusNormal: string;
  liveStatusHigh: string;
  liveStatusUrgentHigh: string;
  toolbarTitle: string;
  toolbarPatient: string;
  toolbarPeriod: string;
  toolbarLastDays: string;
  toolbarLang: string;
  toolbarUnit: string;
  toolbarUrgentLow: string;
  toolbarLow: string;
  toolbarHigh: string;
  toolbarUrgentHigh: string;
  toolbarApply: string;
  toolbarSaveDefault: string;
  toolbarSaving: string;
  toolbarSync: string;
  toolbarSyncing: string;
  toolbarPrintPdf: string;
  toolbarCloudMeta: string;
  toolbarLastError: string;
  agoMinSec: string;
  agoSec: string;
}

const EN: ReportLocaleStrings = {
  langCode: 'en',
  bcp47: 'en-US',
  titlePrefix: 'Glucose Monitor',
  reportTitle: 'Continuous Glucose Monitoring (CGM) — Clinical Assessment & Scale Report',
  patientLabel: 'Patient',
  defaultPatient: 'Patient',
  periodLabel: 'Period',
  daysUnit: 'Days',
  targetLabel: 'Patient Target',
  latestReadingLabel: 'Latest Sensor Reading',
  generatedLabel: 'Generated',
  coverageLabel: 'Data Coverage',
  timezoneLabel: 'Timezone',
  activeTrackingOf: 'active tracking',
  noReadingsMsg: 'No recorded glucose readings found for the selected date range.',
  avgGlucose: 'Mean Glucose',
  timeWeightedHint: 'time-weighted',
  estimatedA1c: 'Estimated HbA1c (GMI)',
  gmiShortDataHint: 'days of data (most reliable at 14+ days)',
  gmiStandardHint: '14+ day standard GMI estimate',
  variabilityCv: 'Variability (%CV)',
  cvStable: 'Stable',
  cvVariable: 'Variable',
  sdHint: 'SD',
  lowestReading: 'Lowest Reading',
  highestReading: 'Highest Reading',
  sec1Title: '1. Time in Range — TIR (Time-Weighted',
  readingsWord: 'readings',
  daysWord: 'days',
  urgentLow: 'Urgent Low',
  low: 'Low',
  normal: 'In Range',
  high: 'High',
  urgentHigh: 'Urgent High',
  hrShort: 'h',
  minShort: 'm',
  perDay: '/day',
  stdRefLabel: 'Standard Clinical Reference',
  hypoLabel: 'Hypoglycemia',
  hypoTarget: 'target <4%',
  severeHypoLabel: 'Severe Hypo',
  severeHypoTarget: 'target <1%',
  sec2Title: '2. Quick Clinical Pattern Summary',
  nightVsDayTitle: 'Night (00–06) vs. Day (06–24)',
  nightWord: 'Night',
  dayWord: 'Day',
  noDataWord: 'No data',
  inTargetWord: 'in range',
  highLowSlotTitle: 'Highest & Lowest Time Window',
  highestWord: 'Highest',
  lowestWord: 'Lowest',
  hypoSafetyTitle: 'Hypoglycemia Safety Summary',
  hyperSummaryTitle: 'Hyperglycemia Summary',
  totalWord: 'Total',
  eventsWord: 'events',
  urgentWord: 'Urgent',
  longestWord: 'Longest',
  sec3Title: '3. 24-Hour Ambulatory Glucose Profile (AGP)',
  phaseNight: 'Night (00–06)',
  phaseMorning: 'Morning (06–12)',
  phaseAfternoon: 'Afternoon (12–18)',
  phaseEvening: 'Evening (18–24)',
  targetRangeSvgLabel: 'Target Range',
  stdUpperSvgLabel: 'Std. clinical upper',
  singleDayCurveLabel: 'Daily glucose curve',
  singleDayNote: '(Single-day data — 25–75% IQR and 10–90% AGP bands form automatically across multiple days)',
  medianLegend: 'Median (50th percentile)',
  iqrLegend: '50% of readings (25th–75th IQR)',
  p1090Legend: '80% of readings (10th–90th)',
  patientTargetLegend: 'Patient target',
  sec4Title: '4. Daily 24-Hour Glucose Curves',
  avgShort: 'Avg',
  tirShort: 'TIR',
  sec5Title: '5. Daily Time-of-Day Scale Table (Time-Weighted Slot Averages)',
  colDate: 'Date',
  slots: [
    'Night (00–06)',
    'Morning / Fasting (06–09)',
    'Late Morning (09–12)',
    'Lunch (12–15)',
    'Afternoon (15–18)',
    'Evening (18–21)',
    'Bedtime (21–24)',
  ],
  slotsShortHtml: [
    'Night<br/>00–06',
    'Morning<br/>06–09',
    'Mid-AM<br/>09–12',
    'Lunch<br/>12–15',
    'Mid-PM<br/>15–18',
    'Evening<br/>18–21',
    'Bedtime<br/>21–24',
  ],
  colDayAvgHtml: 'Daily<br/>Avg',
  colMinMax: 'Min / Max',
  colInRangeHtml: 'In Range<br/>%',
  periodAvgRow: 'PERIOD AVERAGE',
  sec6Title: '6. Out-of-Range & Critical Alert Events',
  lowEventsWord: 'low',
  highEventsWord: 'high events',
  noOutOfRangeMsg: 'No out-of-range events recorded during the selected period.',
  colTimeRange: 'Time Window',
  colPeriod: 'Period',
  colDuration: 'Duration',
  colCategory: 'Category',
  colExtremeVal: 'Extreme Value',
  colCount: 'Readings',
  maxEpisodesNote: 'Showing the 60 most recent events (total:',
  doctorNotesTitle: 'Clinician Assessment / Therapy Notes',
  methodologyLabel: 'Methodology:',
  methodologyText:
    'Mean glucose, %CV, and TIR are computed using Voronoi time-weighting so mixed sampling intervals (1 min / 5 min / 15 min) do not bias results. GMI (%) = 3.31 + 0.02392 × Mean mg/dL (Bergenstal et al., 2018).',
  thresholdsLabel: 'Thresholds:',
  disclaimerText:
    'This document is a statistical summary of CGM data; diagnosis and therapy changes must be guided by a qualified healthcare professional.',
  trends: {
    1: 'Falling Quickly',
    2: 'Falling',
    3: 'Steady',
    4: 'Rising',
    5: 'Rising Quickly',
  },
  liveKicker: 'LIVE GLUCOSE READING',
  liveDelayed15: 'DATA DELAYED (>15 MIN)',
  liveDelayed30: 'SENSOR DATA STALE (>30 MIN)',
  liveWaiting: 'Waiting for data',
  liveDeltaPending: 'Waiting for change',
  liveDeltaPrefix: 'last',
  liveNoData: 'NO DATA',
  liveLastReading: 'Last reading',
  liveAutoRefresh: 'Auto-refresh:',
  liveAutoPaused: 'Auto-refresh paused',
  liveRefreshNow: 'Refresh Live',
  liveRefreshing: 'Refreshing...',
  livePause: 'Pause',
  liveResume: 'Resume',
  liveNewDataMsg: 'New readings recorded.',
  liveReloadReport: 'Refresh Report',
  liveStatusUrgentLow: 'URGENT LOW',
  liveStatusLow: 'LOW',
  liveStatusNormal: 'IN RANGE',
  liveStatusHigh: 'HIGH',
  liveStatusUrgentHigh: 'URGENT HIGH',
  toolbarTitle: 'Report Filters & Threshold Settings',
  toolbarPatient: 'Patient',
  toolbarPeriod: 'Period',
  toolbarLastDays: 'Last {{n}} Days',
  toolbarLang: 'Lang',
  toolbarUnit: 'Unit',
  toolbarUrgentLow: 'Urg. Low',
  toolbarLow: 'Low',
  toolbarHigh: 'High',
  toolbarUrgentHigh: 'Urg. High',
  toolbarApply: 'Apply',
  toolbarSaveDefault: 'Save Defaults',
  toolbarSaving: 'Saving...',
  toolbarSync: 'Sync Report',
  toolbarSyncing: 'Syncing...',
  toolbarPrintPdf: 'Print / Save PDF',
  toolbarCloudMeta: 'Last 24/7 cloud sync: {{time}} • Automatically recorded every 5 minutes',
  toolbarLastError: 'Last Sync Error:',
  agoMinSec: '{{m}}m {{s}}s ago',
  agoSec: '{{s}}s ago',
};

const TR: ReportLocaleStrings = {
  langCode: 'tr',
  bcp47: 'tr-TR',
  titlePrefix: 'Kan Şekeri Takibi',
  reportTitle: 'Sürekli Glikoz İzlem (CGM) — Hekim Değerlendirme & Skala Raporu',
  patientLabel: 'Hasta',
  defaultPatient: 'Hasta',
  periodLabel: 'Dönem',
  daysUnit: 'Gün',
  targetLabel: 'Hasta Hedefi',
  latestReadingLabel: 'Son Sensör Ölçümü',
  generatedLabel: 'Rapor Tarihi',
  coverageLabel: 'Veri Kapsamı',
  timezoneLabel: 'Saat Dilimi',
  activeTrackingOf: 'aktif takip',
  noReadingsMsg: 'Seçilen tarih aralığında henüz kayıtlı ölçüm bulunamadı.',
  avgGlucose: 'Ortalama Glikoz',
  timeWeightedHint: 'zaman ağırlıklı',
  estimatedA1c: 'Tahmini HbA1c (GMI)',
  gmiShortDataHint: 'günlük veri (14+ günde netleşir)',
  gmiStandardHint: '14+ gün standart GMI tahmini',
  variabilityCv: 'Değişkenlik (%CV)',
  cvStable: 'Stabil',
  cvVariable: 'Dalgalı',
  sdHint: 'Std. Sapma',
  lowestReading: 'En Düşük Ölçüm',
  highestReading: 'En Yüksek Ölçüm',
  sec1Title: '1. Hedef Aralıkta Kalma Süresi — TIR (Zaman Ağırlıklı',
  readingsWord: 'ölçüm',
  daysWord: 'gün',
  urgentLow: 'Kritik Düşük',
  low: 'Düşük',
  normal: 'Normal',
  high: 'Yüksek',
  urgentHigh: 'Kritik Yüksek',
  hrShort: 'sa',
  minShort: 'dk',
  perDay: '/gün',
  stdRefLabel: 'Standart Klinik Referans',
  hypoLabel: 'Hipoglisemi',
  hypoTarget: 'hedef <%4',
  severeHypoLabel: 'Ciddi Hipo',
  severeHypoTarget: 'hedef <%1',
  sec2Title: '2. Hekim İçin Hızlı Patern Özeti',
  nightVsDayTitle: 'Gece (00–06) vs. Gündüz (06–24)',
  nightWord: 'Gece',
  dayWord: 'Gündüz',
  noDataWord: 'Veri yok',
  inTargetWord: 'hedefte',
  highLowSlotTitle: 'Gün İçi En Yüksek & En Düşük Saat Dilimi',
  highestWord: 'En yüksek',
  lowestWord: 'En düşük',
  hypoSafetyTitle: 'Hipoglisemi Güvenlik Özeti',
  hyperSummaryTitle: 'Hiperglisemi Özeti',
  totalWord: 'Toplam',
  eventsWord: 'olay',
  urgentWord: 'Kritik',
  longestWord: 'En uzun',
  sec3Title: '3. 24 Saatlik Ambulatuvar Glikoz Profili (AGP)',
  phaseNight: 'Gece (00–06)',
  phaseMorning: 'Sabah (06–12)',
  phaseAfternoon: 'Öğle / İkindi (12–18)',
  phaseEvening: 'Akşam / Gece (18–24)',
  targetRangeSvgLabel: 'Hedef Aralık',
  stdUpperSvgLabel: 'Std. klinik üst',
  singleDayCurveLabel: 'Günlük ölçüm eğrisi',
  singleDayNote: '(Tek günlük veri — birden fazla gün biriktikçe %25–%75 ve %10–%90 AGP dağılım bantları otomatik oluşur)',
  medianLegend: 'Medyan (%50 tipik seyir)',
  iqrLegend: "Ölçümlerin %50'si (%25–%75 IQR)",
  p1090Legend: "Ölçümlerin %80'i (%10–%90)",
  patientTargetLegend: 'Hasta hedefi',
  sec4Title: '4. Gün Gün 24 Saatlik Şeker Seyri',
  avgShort: 'Ort',
  tirShort: 'Hedefte',
  sec5Title: '5. Günlük Saatlik Ölçüm Skala Tablosu (Zaman Ağırlıklı Dilim Ortalamaları)',
  colDate: 'Tarih',
  slots: [
    'Gece (00–06)',
    'Sabah / Açlık (06–09)',
    'Kuşluk (09–12)',
    'Öğle (12–15)',
    'İkindi (15–18)',
    'Akşam (18–21)',
    'Gece Yatış (21–24)',
  ],
  slotsShortHtml: [
    'Gece<br/>00–06',
    'Sabah<br/>06–09',
    'Kuşluk<br/>09–12',
    'Öğle<br/>12–15',
    'İkindi<br/>15–18',
    'Akşam<br/>18–21',
    'Yatış<br/>21–24',
  ],
  colDayAvgHtml: 'Gün<br/>Ort.',
  colMinMax: 'Min / Maks',
  colInRangeHtml: 'Hedefte<br/>%',
  periodAvgRow: 'DÖNEM ORTALAMASI',
  sec6Title: '6. Aralık Dışı & Kritik Uyarı Olayları',
  lowEventsWord: 'düşük',
  highEventsWord: 'yüksek olay',
  noOutOfRangeMsg: 'Seçilen dönemde hedef aralık dışında olay kaydedilmedi.',
  colTimeRange: 'Saat Aralığı',
  colPeriod: 'Dönem',
  colDuration: 'Süre',
  colCategory: 'Sınıf',
  colExtremeVal: 'En Uç Değer',
  colCount: 'Ölçüm',
  maxEpisodesNote: 'En güncel 60 olay listelenmiştir (toplam:',
  doctorNotesTitle: 'Hekim Değerlendirme / Tedavi Notları',
  methodologyLabel: 'Metodoloji:',
  methodologyText:
    'Tüm ortalama, %CV ve TIR değerleri farklı ölçüm sıklıklarından (1 dk / 5 dk / 15 dk) etkilenmemesi için zaman ağırlıklı (Voronoi) yöntemle hesaplanmıştır. Tahmini HbA1c (GMI) = 3.31 + 0.02392 × Ortalama mg/dL (Bergenstal et al., 2018).',
  thresholdsLabel: 'Eşikler:',
  disclaimerText:
    'Bu belge sürekli glikoz izlem (CGM) verilerinin istatistiksel özetidir; tanı ve tedavi değişikliği hekim değerlendirmesi ile yapılmalıdır.',
  trends: {
    1: 'Hızla Düşüyor',
    2: 'Düşüyor',
    3: 'Sabit',
    4: 'Yükseliyor',
    5: 'Hızla Yükseliyor',
  },
  liveKicker: 'CANLI ANLIK ÖLÇÜM',
  liveDelayed15: 'VERİ GECİKİYOR (>15 DK)',
  liveDelayed30: 'SENSÖR VERİSİ GECİKİYOR (>30 DK)',
  liveWaiting: 'Veri bekleniyor',
  liveDeltaPending: 'Değişim bekleniyor',
  liveDeltaPrefix: 'son',
  liveNoData: 'VERİ YOK',
  liveLastReading: 'Son ölçüm',
  liveAutoRefresh: 'Otomatik yenileme:',
  liveAutoPaused: 'Otomatik yenileme duraklatıldı',
  liveRefreshNow: 'Anlık Yenile',
  liveRefreshing: 'Yenileniyor...',
  livePause: 'Duraklat',
  liveResume: 'Devam Et',
  liveNewDataMsg: 'Yeni ölçümler kaydedildi.',
  liveReloadReport: 'Raporu Güncelle',
  liveStatusUrgentLow: 'KRİTİK DÜŞÜK',
  liveStatusLow: 'DÜŞÜK',
  liveStatusNormal: 'NORMAL',
  liveStatusHigh: 'YÜKSEK',
  liveStatusUrgentHigh: 'KRİTİK YÜKSEK',
  toolbarTitle: 'Rapor Filtreleri & Eşik Ayarları',
  toolbarPatient: 'Hasta',
  toolbarPeriod: 'Dönem',
  toolbarLastDays: 'Son {{n}} Gün',
  toolbarLang: 'Dil',
  toolbarUnit: 'Birim',
  toolbarUrgentLow: 'Kr. Düşük',
  toolbarLow: 'Alt',
  toolbarHigh: 'Üst',
  toolbarUrgentHigh: 'Kr. Yüksek',
  toolbarApply: 'Uygula',
  toolbarSaveDefault: 'Varsayılan Kaydet',
  toolbarSaving: 'Kaydediliyor...',
  toolbarSync: 'Raporu Eşitle',
  toolbarSyncing: 'Eşitleniyor...',
  toolbarPrintPdf: 'PDF İndir / Yazdır',
  toolbarCloudMeta: 'Son 7/24 bulut senkronizasyonu: {{time}} • Her 5 dakikada bir otomatik kaydedilir',
  toolbarLastError: 'Son Senkronizasyon Hatası:',
  agoMinSec: '{{m}} dk {{s}} sn önce',
  agoSec: '{{s}} sn önce',
};

const DE: ReportLocaleStrings = {
  ...EN,
  langCode: 'de',
  bcp47: 'de-DE',
  titlePrefix: 'Blutzucker-Monitor',
  reportTitle: 'Kontinuierliche Glukosemessung (CGM) — Klinischer Arztbericht',
  patientLabel: 'Patient',
  defaultPatient: 'Patient',
  periodLabel: 'Zeitraum',
  daysUnit: 'Tage',
  targetLabel: 'Zielbereich',
  latestReadingLabel: 'Letzter Sensorwert',
  generatedLabel: 'Erstellt am',
  coverageLabel: 'Datenabdeckung',
  timezoneLabel: 'Zeitzone',
  activeTrackingOf: 'aktive Erfassung',
  noReadingsMsg: 'Keine gespeicherten Glukosewerte für den gewählten Zeitraum.',
  avgGlucose: 'Mittlere Glukose',
  timeWeightedHint: 'zeitgewichtet',
  estimatedA1c: 'Geschätzter HbA1c (GMI)',
  variabilityCv: 'Variabilität (%CV)',
  cvStable: 'Stabil',
  cvVariable: 'Variabel',
  lowestReading: 'Niedrigster Wert',
  highestReading: 'Höchster Wert',
  sec1Title: '1. Zeit im Zielbereich — TIR (Zeitgewichtet',
  readingsWord: 'Messwerte',
  daysWord: 'Tage',
  urgentLow: 'Sehr Niedrig',
  low: 'Niedrig',
  normal: 'Im Ziel',
  high: 'Hoch',
  urgentHigh: 'Sehr Hoch',
  hrShort: 'Std',
  minShort: 'Min',
  perDay: '/Tag',
  stdRefLabel: 'Klinische Standardreferenz',
  hypoLabel: 'Hypoglykämie',
  hypoTarget: 'Ziel <4%',
  severeHypoLabel: 'Schwere Hypo',
  severeHypoTarget: 'Ziel <1%',
  sec2Title: '2. Klinische Musterübersicht',
  nightVsDayTitle: 'Nacht (00–06) vs. Tag (06–24)',
  nightWord: 'Nacht',
  dayWord: 'Tag',
  noDataWord: 'Keine Daten',
  inTargetWord: 'im Ziel',
  sec3Title: '3. 24-Stunden-Glukoseprofil (AGP)',
  sec4Title: '4. Tägliche 24-Stunden-Verläufe',
  sec5Title: '5. Tägliche Tageszeiten-Skala (Zeitgewichtete Mittelwerte)',
  colDate: 'Datum',
  periodAvgRow: 'ZEITRAUM-DURCHSCHNITT',
  sec6Title: '6. Ereignisse außerhalb des Zielbereichs',
  doctorNotesTitle: 'Ärztliche Bewertung / Therapienotizen',
  trends: { 1: 'Stark fallend', 2: 'Fallend', 3: 'Stabil', 4: 'Steigend', 5: 'Stark steigend' },
  liveKicker: 'LIVE-MESSWERT',
  liveRefreshNow: 'Aktualisieren',
  toolbarPrintPdf: 'PDF drucken / speichern',
};

const ES: ReportLocaleStrings = {
  ...EN,
  langCode: 'es',
  bcp47: 'es-ES',
  titlePrefix: 'Monitor de Glucosa',
  reportTitle: 'Monitorización Continua de Glucosa (MCG) — Informe Clínico',
  patientLabel: 'Paciente',
  defaultPatient: 'Paciente',
  periodLabel: 'Período',
  daysUnit: 'Días',
  targetLabel: 'Objetivo',
  latestReadingLabel: 'Última Lectura',
  generatedLabel: 'Generado',
  coverageLabel: 'Cobertura',
  timezoneLabel: 'Zona Horaria',
  avgGlucose: 'Glucosa Media',
  estimatedA1c: 'HbA1c Estimada (GMI)',
  variabilityCv: 'Variabilidad (%CV)',
  cvStable: 'Estable',
  cvVariable: 'Variable',
  lowestReading: 'Valor Mínimo',
  highestReading: 'Valor Máximo',
  sec1Title: '1. Tiempo en Rango — TIR (Ponderado por tiempo',
  urgentLow: 'Muy Bajo',
  low: 'Bajo',
  normal: 'En Rango',
  high: 'Alto',
  urgentHigh: 'Muy Alto',
  perDay: '/día',
  sec2Title: '2. Resumen Clínico de Patrones',
  nightWord: 'Noche',
  dayWord: 'Día',
  sec3Title: '3. Perfil Glucémico Ambulatorio 24h (AGP)',
  sec4Title: '4. Curvas Diarias de 24 Horas',
  sec5Title: '5. Tabla Diaria por Franjas Horarias',
  colDate: 'Fecha',
  periodAvgRow: 'PROMEDIO DEL PERÍODO',
  sec6Title: '6. Eventos Fuera de Rango',
  doctorNotesTitle: 'Notas del Médico / Tratamiento',
  trends: { 1: 'Bajando rápido', 2: 'Bajando', 3: 'Estable', 4: 'Subiendo', 5: 'Subiendo rápido' },
  liveKicker: 'LECTURA EN VIVO',
  toolbarPrintPdf: 'Imprimir / Guardar PDF',
};

const FR: ReportLocaleStrings = {
  ...EN,
  langCode: 'fr',
  bcp47: 'fr-FR',
  titlePrefix: 'Suivi Glycémie',
  reportTitle: 'Mesure Continue du Glucose (MCG) — Rapport Médical',
  patientLabel: 'Patient',
  defaultPatient: 'Patient',
  periodLabel: 'Période',
  daysUnit: 'Jours',
  targetLabel: 'Cible',
  latestReadingLabel: 'Dernière Mesure',
  generatedLabel: 'Généré le',
  coverageLabel: 'Couverture',
  timezoneLabel: 'Fuseau horaire',
  avgGlucose: 'Glycémie Moyenne',
  estimatedA1c: 'HbA1c Estimée (GMI)',
  variabilityCv: 'Variabilité (%CV)',
  cvStable: 'Stable',
  cvVariable: 'Variable',
  lowestReading: 'Minimum',
  highestReading: 'Maximum',
  sec1Title: '1. Temps dans la Cible — TIR (Pondéré',
  urgentLow: 'Très Bas',
  low: 'Bas',
  normal: 'Dans la Cible',
  high: 'Élevé',
  urgentHigh: 'Très Élevé',
  perDay: '/jour',
  sec2Title: '2. Synthèse Clinique des Tendances',
  nightWord: 'Nuit',
  dayWord: 'Jour',
  sec3Title: '3. Profil Glycémique Ambulatoire 24h (AGP)',
  sec4Title: '4. Courbes Journalières sur 24 Heures',
  sec5Title: '5. Tableau Quotidien par Tranche Horaire',
  colDate: 'Date',
  periodAvgRow: 'MOYENNE DE LA PÉRIODE',
  sec6Title: '6. Événements Hors Cible',
  doctorNotesTitle: 'Notes du Médecin / Traitement',
  trends: { 1: 'Baisse rapide', 2: 'En baisse', 3: 'Stable', 4: 'En hausse', 5: 'Hausse rapide' },
  liveKicker: 'MESURE EN DIRECT',
  toolbarPrintPdf: 'Imprimer / Enregistrer PDF',
};

const IT: ReportLocaleStrings = {
  ...EN,
  langCode: 'it',
  bcp47: 'it-IT',
  titlePrefix: 'Monitor Glicemia',
  reportTitle: 'Monitoraggio Continuo del Glucosio (CGM) — Referto Medico',
  patientLabel: 'Paziente',
  defaultPatient: 'Paziente',
  periodLabel: 'Periodo',
  daysUnit: 'Giorni',
  targetLabel: 'Intervallo Target',
  latestReadingLabel: 'Ultima Lettura',
  avgGlucose: 'Glicemia Media',
  estimatedA1c: 'HbA1c Stimata (GMI)',
  variabilityCv: 'Variabilità (%CV)',
  cvStable: 'Stabile',
  cvVariable: 'Variabile',
  sec1Title: '1. Tempo nel Range — TIR (Ponderato nel tempo',
  normal: 'Nel Range',
  periodAvgRow: 'MEDIA DEL PERIODO',
  doctorNotesTitle: 'Note del Medico / Terapia',
  trends: { 1: 'In rapido calo', 2: 'In calo', 3: 'Stabile', 4: 'In aumento', 5: 'In rapido aumento' },
  liveKicker: 'LETTURA IN TEMPO REALE',
  toolbarPrintPdf: 'Stampa / Salva PDF',
};

const RU: ReportLocaleStrings = {
  ...EN,
  langCode: 'ru',
  bcp47: 'ru-RU',
  titlePrefix: 'Монитор Глюкозы',
  reportTitle: 'Непрерывный мониторинг глюкозы (НМГ) — Медицинский отчёт',
  patientLabel: 'Пациент',
  defaultPatient: 'Пациент',
  periodLabel: 'Период',
  daysUnit: 'дн.',
  targetLabel: 'Целевой диапазон',
  latestReadingLabel: 'Последнее измерение',
  generatedLabel: 'Создано',
  coverageLabel: 'Охват данных',
  timezoneLabel: 'Часовой пояс',
  avgGlucose: 'Средняя глюкоза',
  estimatedA1c: 'Расчётный HbA1c (GMI)',
  variabilityCv: 'Вариабельность (%CV)',
  cvStable: 'Стабильно',
  cvVariable: 'Нестабильно',
  lowestReading: 'Минимум',
  highestReading: 'Максимум',
  sec1Title: '1. Время в целевом диапазоне — TIR (По времени',
  urgentLow: 'Крит. низкий',
  low: 'Низкий',
  normal: 'В норме',
  high: 'Высокий',
  urgentHigh: 'Крит. высокий',
  hrShort: 'ч',
  minShort: 'м',
  perDay: '/день',
  sec2Title: '2. Краткий клинический обзор',
  nightWord: 'Ночь',
  dayWord: 'День',
  sec3Title: '3. 24-часовой амбулаторный профиль глюкозы (AGP)',
  sec4Title: '4. Ежедневные 24-часовые графики',
  sec5Title: '5. Таблица по времени суток',
  colDate: 'Дата',
  periodAvgRow: 'СРЕДНЕЕ ЗА ПЕРИОД',
  sec6Title: '6. События вне целевого диапазона',
  doctorNotesTitle: 'Заметки врача / Терапия',
  trends: { 1: 'Быстро падает', 2: 'Падает', 3: 'Стабильно', 4: 'Растёт', 5: 'Быстро растёт' },
  liveKicker: 'ТЕКУЩЕЕ ИЗМЕРЕНИЕ',
  toolbarPrintPdf: 'Печать / Сохранить PDF',
};

const AR: ReportLocaleStrings = {
  ...EN,
  langCode: 'ar',
  bcp47: 'ar-SA',
  rtl: true,
  titlePrefix: 'مراقبة سكر الدم',
  reportTitle: 'المراقبة المستمرة للجلوكوز (CGM) — تقرير التقييم الطبي',
  patientLabel: 'المريض',
  defaultPatient: 'المريض',
  periodLabel: 'الفترة',
  daysUnit: 'أيام',
  targetLabel: 'النطاق المستهدف',
  latestReadingLabel: 'آخر قراءة للحساس',
  generatedLabel: 'تاريخ التقرير',
  coverageLabel: 'تغطية البيانات',
  timezoneLabel: 'المنطقة الزمنية',
  avgGlucose: 'متوسط الجلوكوز',
  estimatedA1c: 'السكر التراكمي التقديري (GMI)',
  variabilityCv: 'التباين (%CV)',
  cvStable: 'مستقر',
  cvVariable: 'متقلب',
  lowestReading: 'أدنى قراءة',
  highestReading: 'أعلى قراءة',
  sec1Title: '1. الوقت ضمن النطاق المستهدف — TIR (مرجح بالزمن',
  urgentLow: 'انخفاض حرج',
  low: 'منخفض',
  normal: 'طبيعي',
  high: 'مرتفع',
  urgentHigh: 'ارتفاع حرج',
  hrShort: 'س',
  minShort: 'د',
  perDay: '/يوم',
  sec2Title: '2. ملخص الأنماط السريرية',
  nightWord: 'ليل',
  dayWord: 'نهار',
  sec3Title: '3. ملف الجلوكوز اليومي (24 ساعة - AGP)',
  sec4Title: '4. المنحنيات اليومية (24 ساعة)',
  sec5Title: '5. جدول القياسات اليومي حسب الفترات',
  colDate: 'التاريخ',
  periodAvgRow: 'متوسط الفترة',
  sec6Title: '6. الأحداث خارج النطاق المستهدف',
  doctorNotesTitle: 'ملاحظات الطبيب / خطة العلاج',
  trends: { 1: 'ينخفض بسرعة', 2: 'ينخفض', 3: 'مستقر', 4: 'يرتفع', 5: 'يرتفع بسرعة' },
  liveKicker: 'القراءة المباشرة الآن',
  toolbarPrintPdf: 'طباعة / حفظ PDF',
};

const LOCALE_MAP: Record<string, ReportLocaleStrings> = {
  en: EN,
  tr: TR,
  de: DE,
  es: ES,
  fr: FR,
  it: IT,
  ru: RU,
  ar: AR,
};

export const SUPPORTED_REPORT_LANGS: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'it', label: 'Italiano' },
  { code: 'ru', label: 'Русский' },
  { code: 'ar', label: 'العربية' },
];

export function getReportStrings(lang?: string | null): ReportLocaleStrings {
  const clean = (lang || 'en').toLowerCase().split('-')[0].trim();
  return LOCALE_MAP[clean] ?? EN;
}
