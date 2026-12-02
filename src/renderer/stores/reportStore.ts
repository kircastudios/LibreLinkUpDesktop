import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type ReportStore = {
  patientName: string;
  cloudWorkerUrl: string;
  cloudApiSecret: string;
  setPatientName: (name: string) => void;
  setCloudWorkerUrl: (url: string) => void;
  setCloudApiSecret: (secret: string) => void;
};

export const useReportStore = create<ReportStore>()(
  persist(
    (set) => ({
      patientName: '',
      cloudWorkerUrl: '',
      cloudApiSecret: '',
      setPatientName: (patientName: string) => set(() => ({ patientName })),
      setCloudWorkerUrl: (cloudWorkerUrl: string) =>
        set(() => ({ cloudWorkerUrl })),
      setCloudApiSecret: (cloudApiSecret: string) =>
        set(() => ({ cloudApiSecret })),
    }),
    {
      name: 'report-settings-storage',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'report-settings-storage') {
      useReportStore.persist.rehydrate();
    }
  });
}
