export interface QueueEntry { cost: number; node: number; origin: number }

function less(a: QueueEntry, b: QueueEntry) {
  return a.cost < b.cost || (a.cost === b.cost && (a.node < b.node || (a.node === b.node && a.origin < b.origin)))
}

export class MinHeap {
  private entries: QueueEntry[] = []
  get size() { return this.entries.length }
  peek() { return this.entries[0] as QueueEntry | undefined }

  push(entry: QueueEntry) {
    const entries = this.entries
    let position = entries.length
    entries.push(entry)
    while (position > 0) {
      const parent = (position - 1) >>> 1
      if (!less(entry, entries[parent])) break
      entries[position] = entries[parent]
      position = parent
    }
    entries[position] = entry
  }

  pop() {
    const entries = this.entries
    const first = entries[0]
    const tail = entries.pop()
    if (!tail || !entries.length) return first as QueueEntry | undefined

    let position = 0
    while (position * 2 + 1 < entries.length) {
      let child = position * 2 + 1
      if (child + 1 < entries.length && less(entries[child + 1], entries[child])) child++
      if (!less(entries[child], tail)) break
      entries[position] = entries[child]
      position = child
    }
    entries[position] = tail
    return first
  }
}
