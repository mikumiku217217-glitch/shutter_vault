import type { Transition } from 'motion/react';

/**
 * Apple WWDC "Designing Fluid Interfaces" に基づく物理モーション定数・関数
 */

/** 標準UIスプリング（臨界減衰・跳ね返りなし・上品に収束） */
export const APPLE_SPRING: Transition = {
  type: 'spring',
  bounce: 0,
  duration: 0.36,
};

/** 細かいボタンやトグル向けのキレのあるスプリング */
export const APPLE_SPRING_SNAPPY: Transition = {
  type: 'spring',
  bounce: 0,
  duration: 0.24,
};

/** モーダル・ドロワー用の落ち着いたシートスプリング */
export const APPLE_SPRING_SHEET: Transition = {
  type: 'spring',
  bounce: 0,
  duration: 0.38,
};

/** フリック・スワイプなど慣性を伴うジェスチャー専用（微細な跳ね返り） */
export const APPLE_SPRING_MOMENTUM: Transition = {
  type: 'spring',
  bounce: 0.18,
  duration: 0.38,
};

/**
 * 指数減衰による慣性到達点の予測（Apple公式式）
 * @param initialVelocity px/s
 * @param decelerationRate 通常スクロール 0.998 / スナップ向け 0.992
 */
export function projectMomentum(initialVelocity: number, decelerationRate = 0.992): number {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * 端に達したときのゴムのようなソフトな抵抗（ラバーバンド）
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
