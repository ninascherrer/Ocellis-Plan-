import { useState, type CSSProperties, type RefObject } from 'react';
import type { Categorie, Espace } from '../types';
import { CheckIcon, CloseIcon, InfoIcon, LinkIcon, TargetIcon, UsersIcon } from './Icons';

interface ZoneDetailsProps {
  panelRef: RefObject<HTMLElement | null>;
  espace: Espace;
  categorie: Categorie | undefined;
  onClose: () => void;
  onFocus: () => void;
}

export function ZoneDetails({ panelRef, espace, categorie, onClose, onFocus }: ZoneDetailsProps) {
  const [copied, setCopied] = useState(false);
  const infos = (espace.infos ?? []).filter((info) => info.trim() !== '');
  const conception = (espace.conception ?? []).filter((c) => c.texte.trim() !== '');
  const regles = (espace.regles ?? []).filter((r) => r.trim() !== '');

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Presse-papiers indisponible : l'adresse reste visible dans la barre du navigateur.
    }
  };

  return (
    <section
      ref={panelRef}
      key={espace.id}
      className="details"
      data-no-pan
      aria-live="polite"
      aria-labelledby="details-title"
      style={{ '--cat-color': categorie?.couleur } as CSSProperties}
    >
      <div className="details-grabber" aria-hidden="true" />
      <header className="details-header">
        <p className="details-category">
          <span className="swatch" aria-hidden="true" />
          {categorie?.libelle ?? espace.categorie}
        </p>
        <button type="button" className="icon-button details-close" aria-label="Fermer la fiche" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      <h2 id="details-title" className="details-title">
        {espace.nom}
      </h2>

      {espace.aConfirmer && (
        <p className="badge-pending">
          <span className="pending-dot" aria-hidden="true" />
          Informations à confirmer
        </p>
      )}

      {espace.concept && <p className="details-concept">{espace.concept}</p>}

      {espace.description && <p className="details-description">{espace.description}</p>}

      {infos.length > 0 && (
        <ul className="details-chips" aria-label="Infos pratiques">
          {infos.map((info, i) => {
            const [cle, ...reste] = info.split(' : ');
            const places = /\bplaces?\b/i.test(info);
            return (
              <li key={i} className="details-chip">
                {places ? <UsersIcon width={15} height={15} /> : <InfoIcon width={15} height={15} />}
                {reste.length ? (
                  <span>
                    <span className="details-chip-cle">{cle}</span> {reste.join(' : ')}
                  </span>
                ) : (
                  <span>{info}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {regles.length > 0 && (
        <section className="details-section details-regles" aria-labelledby="details-regles-titre">
          <h3 id="details-regles-titre" className="details-section-titre">
            Règles de vie
          </h3>
          <ul>
            {regles.map((r, i) => (
              <li key={i}>
                <span className="details-regle-puce" aria-hidden="true">
                  <CheckIcon width={12} height={12} />
                </span>
                {r}
              </li>
            ))}
          </ul>
        </section>
      )}

      {conception.length > 0 && (
        <section className="details-section" aria-labelledby="details-conception-titre">
          <h3 id="details-conception-titre" className="details-section-titre">
            Conception
          </h3>
          <dl className="details-conception">
            {conception.map((c, i) => (
              <div key={i}>
                <dt>{c.theme}</dt>
                <dd>{c.texte}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="details-actions">
        <button type="button" className="button button-primary" onClick={onFocus}>
          <TargetIcon width={16} height={16} />
          Centrer sur le plan
        </button>
        <button type="button" className="button button-ghost" onClick={copyLink}>
          <LinkIcon width={16} height={16} />
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
      </div>
    </section>
  );
}
