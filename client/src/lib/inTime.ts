/** What comes in time, or that instead. */
export const inTime = <T>(asked: Promise<T>, otherwise: () => T, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<T>((done) => void (timer = setTimeout(() => done(otherwise()), ms)));
  return Promise.race([asked.catch(otherwise), late]).finally(() => clearTimeout(timer));
};
