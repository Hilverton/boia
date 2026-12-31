// Uma execução por chave de cada vez: quem chega enquanto ela corre recebe a mesma promessa.
// Vale só dentro desta instância do servidor (memória do processo).

export function createSingleFlight<T>(): (key: string, run: () => Promise<T>) => Promise<T> {
  const inFlight = new Map<string, Promise<T>>();
  return (key, run) => {
    const current = inFlight.get(key);
    if (current) return current;
    // Gravada antes de qualquer await do chamador; liberada quando termina, com sucesso ou erro.
    const flight = (async () => run())().finally(() => inFlight.delete(key));
    inFlight.set(key, flight);
    return flight;
  };
}
