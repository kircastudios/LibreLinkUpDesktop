export class AudioManager {
  private static instance: AudioManager;
  private audioInstance: HTMLAudioElement | null = null;
  private isPlaying: boolean = false;

  private constructor() {}

  public static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }

  private cleanup(): void {
    if (!this.audioInstance) return;
    try {
      this.audioInstance.onplay = null;
      this.audioInstance.onended = null;
      this.audioInstance.onerror = null;
      this.audioInstance.pause();
      this.audioInstance.src = '';
    } catch {
      // ignore cleanup failures
    }
    this.audioInstance = null;
  }

  public async playAudio(audioFilePath: string): Promise<boolean> {
    if (this.isPlaying) {
      return true;
    }

    this.isPlaying = true;
    this.cleanup();

    try {
      const audio = new Audio(audioFilePath);
      this.audioInstance = audio;

      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean, clearPlaying: boolean) => {
          if (clearPlaying) {
            this.isPlaying = false;
            this.cleanup();
          }
          if (!settled) {
            settled = true;
            resolve(ok);
          }
        };

        audio.onplay = () => {
          finish(true, false);
        };

        audio.onended = () => {
          finish(true, true);
        };

        audio.onerror = () => {
          console.error('Audio playback error.');
          finish(false, true);
        };

        audio
          .play()
          .then(() => {
            finish(true, false);
          })
          .catch((err) => {
            console.error('Error playing audio:', err);
            finish(false, true);
          });
      });
    } catch (err) {
      console.error('Error initializing audio:', err);
      this.isPlaying = false;
      this.cleanup();
      return false;
    }
  }
}
