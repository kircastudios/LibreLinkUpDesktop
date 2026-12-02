/* eslint import/prefer-default-export: off */
import { URL, pathToFileURL } from "url"
import path from "path"

export function resolveHtmlPath(htmlFileName: string) {
  if (process.env.NODE_ENV === 'development') {
    const port = process.env.PORT || 1212
    const url = new URL(`http://localhost:${port}`)
    url.pathname = htmlFileName
    return url.href
  }
  // pathToFileURL percent-encodes spaces, '#', '%' and other reserved characters
  // so install paths like "C:\Users\C#Dev\..." produce a valid file:// URL.
  return pathToFileURL(path.resolve(__dirname, '../renderer/', htmlFileName)).href
}
