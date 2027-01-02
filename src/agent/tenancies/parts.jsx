// Shared by the cards on the tenancy page

export const Row = ({ children }) => <div className="actions">{children}</div>;
export const Open = ({ href, children }) => (
  <a className="btn outline" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);
