/** "7:40 pm" */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** "1 h 5 min" */
export const lasting = (ms: number) => {
  const min = Math.max(0, Math.floor(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};
export const phonesText = (n: number) => (n === 1 ? '1 phone' : `${n} phones`);
/** "482 113": read out in two halves. */
export const spaced = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
