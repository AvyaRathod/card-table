/** Answers meant for one signed-in person or one table (accounts, cafe settings, Wi-Fi, numbers): never kept in the phone's offline cache. */
export const isPrivate = (path: string) => /^\/(me|(admin|partner|tables)\/api)(\/|$)/.test(path);
