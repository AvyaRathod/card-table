/** Answers meant for one signed-in person or one table (accounts, cafe settings, Wi-Fi, numbers), and a cafe's tagged links (/q), where the server says where to go: never kept in the phone's offline cache. */
export const isPrivate = (path: string) => /^\/(me|q|(admin|partner|tables)\/api)(\/|$)/.test(path);
