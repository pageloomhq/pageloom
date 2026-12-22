/**
 * Runs `job` when asked, one run at a time: however often it is asked for during a run, it runs once more
 * afterwards. A job reads what it works on when it starts, so the last run always has the newest.
 */
export function oneAtATime(job: (newer: () => boolean) => Promise<void>) {
  let busy = false;
  let again = false;
  const ask = () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    again = false;
    void job(() => again).finally(() => {
      busy = false;
      if (again) ask();
    });
  };
  return ask;
}
