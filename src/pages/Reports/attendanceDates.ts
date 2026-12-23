const local = new Intl.DateTimeFormat('sv-SE', { timeZone:'Africa/Douala' })
export const day = (value: string | Date) => local.format(new Date(value))
export function period(key:string, today:string): [string,string] {
  const date = new Date(today)
  if (key === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7)
  else date.setUTCDate(1)
  if (key === 'previous') {
    date.setUTCDate(0)
    const end = day(date)
    date.setUTCDate(1)
    return [day(date),end]
  }
  return [day(date),today]
}
