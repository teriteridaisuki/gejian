import { readUtf8 } from './library'

export type LinkedFile = {
  dir: string
  folder: FileSystemDirectoryHandle
  file: FileSystemFileHandle
  raw: string
}

export function createDirectoryLinks() {
  const links = new Map<string, LinkedFile>()
  let activeFolder: FileSystemDirectoryHandle | null = null
  let activeDir = ''

  function getFolder() {
    return activeFolder
  }

  function getDir() {
    return activeDir
  }

  function setFolder(dir: string, folder: FileSystemDirectoryHandle) {
    if (activeDir !== dir) {
      links.clear()
    }
    activeDir = dir
    activeFolder = folder
  }

  function get(id: string) {
    return links.get(id)
  }

  function has(id: string) {
    return links.has(id)
  }

  function set(id: string, entry: LinkedFile) {
    links.set(id, entry)
  }

  function remove(id: string) {
    links.delete(id)
  }

  function snapshot() {
    return new Map(links)
  }

  function clear() {
    links.clear()
  }

  async function writeLinked(id: string, txt: string): Promise<LinkedFile | null> {
    const entry = links.get(id)
    if (!entry) return null
    const latest = await readUtf8(await entry.file.getFile())
    if (latest !== entry.raw) {
      throw Error('文件已在外部修改，请另存副本或重新扫描')
    }
    const stream = await entry.file.createWritable()
    await stream.write(txt)
    await stream.close()
    entry.raw = txt
    return entry
  }

  async function deleteLinked(id: string): Promise<void> {
    // Capture the exact directory handle and file handle before awaiting so a folder switch
    // cannot accidentally delete a same-named file from a different directory.
    const entry = links.get(id)
    if (!entry) return
    const latest = await readUtf8(await entry.file.getFile())
    if (latest !== entry.raw) {
      throw Error('文件内容已变化，请重新扫描')
    }
    await entry.folder.removeEntry(entry.file.name)
    links.delete(id)
  }

  return {
    getFolder,
    getDir,
    setFolder,
    get,
    has,
    set,
    remove,
    snapshot,
    clear,
    writeLinked,
    deleteLinked,
  }
}
