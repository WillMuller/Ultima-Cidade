// Persistência local do jogo (localStorage do navegador).
const KEY = "ultima-cidade-save";

export const api = {
  async getSave(_args?: Record<string, never>): Promise<{ state: string | null; updatedAt: string | null }> {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return { state: null, updatedAt: null };
      const parsed = JSON.parse(raw) as { state: string; updatedAt: string };
      return { state: parsed.state, updatedAt: parsed.updatedAt };
    } catch {
      return { state: null, updatedAt: null };
    }
  },
  async putSave(args: { state: string }): Promise<{ ok: boolean }> {
    localStorage.setItem(KEY, JSON.stringify({ state: args.state, updatedAt: new Date().toISOString() }));
    return { ok: true };
  },
  async resetSave(_args?: Record<string, never>): Promise<{ ok: boolean }> {
    localStorage.removeItem(KEY);
    return { ok: true };
  },
};
