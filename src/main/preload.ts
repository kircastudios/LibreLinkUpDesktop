// Disable no-unused-vars, broken for spread args
/* eslint no-unused-vars: off */
import { contextBridge, ipcRenderer, IpcRendererEvent } from "electron"

const ALLOWED_INVOKE_CHANNELS = new Set([
  'get-window-mode',
  'get-always-on-top',
  'set-always-on-top',
  'get-skip-taskbar',
  'set-skip-taskbar',
  'get-alert-sound-file',
  'upload-custom-alert-sound',
  'save-glucose-readings',
  'load-glucose-readings',
  'generate-doctor-pdf',
  'get-auto-launch',
  'set-auto-launch',
  'open-external-url',
  'cloudflare-verify-token',
  'cloudflare-deploy-worker',
])

const ALLOWED_SEND_CHANNELS = new Set([
  'open-new-window',
  'set-window-mode',
  'set-window-presentation',
  'window-minimize',
  'window-close',
  'logout',
  'refresh-all',
  'refresh-primary',
  'trigger-warning-alerts',
  'update-tray-number',
  'update-tray-status',
  'create-tray',
  'destroy-tray',
])

const ALLOWED_ON_CHANNELS = new Set([
  'logout-event',
  'tray-number-updated',
  'cloudflare-deploy-progress',
])

export type Channels = string

const electronHandler = {
  ipcRenderer: {
    invoke(channel: Channels, ...args: unknown[]): Promise<any> {
      if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
        return Promise.reject(new Error(`Blocked IPC invoke channel: ${channel}`))
      }
      return ipcRenderer.invoke(channel, ...args)
    },
    sendMessage(channel: Channels, ...args: unknown[]) {
      if (!ALLOWED_SEND_CHANNELS.has(channel)) {
        throw new Error(`Blocked IPC send channel: ${channel}`)
      }
      ipcRenderer.send(channel, ...args)
    },
    on(channel: Channels, func: (...args: unknown[]) => void) {
      if (!ALLOWED_ON_CHANNELS.has(channel)) {
        throw new Error(`Blocked IPC listener channel: ${channel}`)
      }
      const subscription = (_event: IpcRendererEvent, ...args: unknown[]) =>
        func(...args)
      ipcRenderer.on(channel, subscription)

      return () => {
        ipcRenderer.removeListener(channel, subscription)
      }
    },
    once(channel: Channels, func: (...args: unknown[]) => void) {
      if (!ALLOWED_ON_CHANNELS.has(channel)) {
        throw new Error(`Blocked IPC listener channel: ${channel}`)
      }
      ipcRenderer.once(channel, (_event, ...args) => func(...args))
    },
  },
}

contextBridge.exposeInMainWorld('electron', electronHandler)

export type ElectronHandler = typeof electronHandler
