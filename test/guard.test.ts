import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertClickable, assertNavigable, assertWithinBudget, GuardError, isAllowedHost, isForbiddenControl, isForbiddenUrl,
} from '../src/guard.ts';

test('only the configured store is reachable', () => {
  assert.equal(isAllowedHost('https://www.auchan.fr/recherche?text=x', ['auchan.fr']), true);
  assert.equal(isAllowedHost('https://compte.auchan.fr/', ['auchan.fr']), true);
  assert.equal(isAllowedHost('https://auchan.fr.evil.com/', ['auchan.fr']), false);
  assert.equal(isAllowedHost('https://www.carrefour.fr/', ['auchan.fr']), false);
  assert.throws(() => assertNavigable('https://example.com/', ['auchan.fr']), GuardError);
});

test('cart page allowed, every later checkout step blocked', () => {
  assert.equal(isForbiddenUrl('https://www.auchan.fr/checkout/cart/'), false);
  assert.equal(isForbiddenUrl('https://www.auchan.fr/checkout/cart'), false);
  for (const u of [
    'https://www.auchan.fr/checkout/delivery/',
    'https://www.auchan.fr/checkout/payment',
    'https://www.auchan.fr/checkout/',
    'https://www.auchan.fr/paiement/carte',
    'https://www.auchan.fr/mon-compte/abonnement',
    'https://www.auchan.fr/choisir-creneau',
  ]) assert.equal(isForbiddenUrl(u), true, u);
  assert.equal(isForbiddenUrl('https://www.auchan.fr/carottes/pr-C1351964'), false);
  assert.equal(isForbiddenUrl('https://www.carrefour.fr/s?q=lait'), false);
  assert.equal(isForbiddenUrl('https://www.carrefour.fr/p/x-3276554163158'), false);
  assert.throws(() => assertNavigable('https://www.auchan.fr/checkout/payment', ['auchan.fr']), /结账/);
});

test('checkout-type buttons cannot be clicked', () => {
  for (const label of ['Valider mon panier', 'Commander', 'Payer 92,50 €', 'Choisir un créneau', 'Confirmer la commande', "S'abonner à Auchan+", 'Vider mon panier', 'Donner 1€ à Linkee', 'Mettre de côté', 'Valider ce code promo']) {
    assert.equal(isForbiddenControl(label), true, label);
  }
  for (const label of ['Ajouter 1 quantité de Carottes 1 kg au panier', 'Enlever une quantité pour Poivrons prix bas', 'Supprimer ce produit du panier', 'Continuer sans accepter',
    "Ajouter 1 Lait Demi-Écrémé CARREFOUR CLASSIC'", "Supprimer Lait Demi-Écrémé CARREFOUR CLASSIC' du panier", 'Ajouter au panier', 'Continuer mes achats',
    'Montant du ou des paniers 1,43 € 1 articles', 'Fermer la fenêtre']) {
    assert.equal(isForbiddenControl(label), false, label);
  }
  assert.throws(() => assertClickable('Valider mon panier'), GuardError);
});

test('budget cap is hard', () => {
  assert.doesNotThrow(() => assertWithinBudget(100, 20, 120));
  assert.throws(() => assertWithinBudget(100, 20.01, 120), /预算上限/);
});
