import { createContext, useContext } from 'react';
import { useCypher } from '../hooks/useCypher';

const CypherContext = createContext(null);

export const CypherProvider = ({ children }) => {
  const cypher = useCypher();
  return (
    <CypherContext.Provider value={cypher}>
      {children}
    </CypherContext.Provider>
  );
};

export const useCypherContext = () => {
  const ctx = useContext(CypherContext);
  if (!ctx) throw new Error('useCypherContext must be used within CypherProvider');
  return ctx;
};
