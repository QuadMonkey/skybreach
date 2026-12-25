import { INPUT } from './config';
import type { PlayerInput } from './sim/types';

export class InputManager {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();
  readonly player: PlayerInput = { move: 0, fire: false, overdrive: false, dash: false, missile: false };
  /** True while the last input came from a gamepad, so prompts can match. */
  usingGamepad = false;
  anyPressed = false;
  gamepadConfirm = false;
  gamepadBack = false;
  gamepadPause = false;
  gamepadX = 0;
  gamepadY = 0;
  private previousGamepadButtons = 0;

  constructor() {
    window.addEventListener('keydown', (event) => {
      // Browser shortcuts such as Ctrl+F are not game keys, and a held key only counts once.
      if (!this.held.has(event.code) && !event.ctrlKey && !event.metaKey && !event.altKey) {
        this.pressed.add(event.code);
        this.anyPressed = true;
      }
      this.held.add(event.code);
      this.usingGamepad = false;
      if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault();
    });
    window.addEventListener('keyup', (event) => {
      this.held.delete(event.code);
      this.released.add(event.code);
    });
    window.addEventListener('blur', () => this.held.clear());
  }

  sample(): void {
    const pads = navigator.getGamepads();
    let pad: Gamepad | undefined;
    for (const candidate of pads) {
      if (candidate?.connected) {
        pad = candidate;
        break;
      }
    }
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');
    let move = Number(right) - Number(left);
    let fire = this.held.has('Space');
    let dash = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    let missile = this.held.has('KeyE') || this.held.has('KeyW') || this.held.has('ArrowUp');
    let overdrive = this.held.has('KeyQ') || this.held.has('KeyS') || this.held.has('ArrowDown');
    this.gamepadX = 0;
    this.gamepadY = 0;
    this.gamepadConfirm = false;
    this.gamepadBack = false;
    this.gamepadPause = false;
    let buttons = 0;
    if (pad) {
      const axisX = pad.axes[0] ?? 0;
      const axisY = pad.axes[1] ?? 0;
      this.gamepadX = Math.abs(axisX) >= INPUT.gamepadDeadzone ? axisX : 0;
      this.gamepadY = Math.abs(axisY) >= INPUT.gamepadDeadzone ? axisY : 0;
      if (pad.buttons[14]?.pressed) this.gamepadX = -1;
      if (pad.buttons[15]?.pressed) this.gamepadX = 1;
      if (pad.buttons[12]?.pressed) this.gamepadY = -1;
      if (pad.buttons[13]?.pressed) this.gamepadY = 1;
      if (move === 0) move = this.gamepadX;
      fire ||= Boolean(pad.buttons[0]?.pressed || (pad.buttons[7]?.value ?? 0) >= INPUT.triggerThreshold);
      dash ||= Boolean(pad.buttons[1]?.pressed || pad.buttons[4]?.pressed);
      missile ||= Boolean(pad.buttons[2]?.pressed || pad.buttons[5]?.pressed);
      overdrive ||= Boolean(pad.buttons[3]?.pressed || (pad.buttons[6]?.value ?? 0) >= INPUT.triggerThreshold);
      for (let index = 0; index < pad.buttons.length; index += 1) {
        if (pad.buttons[index]?.pressed) buttons |= 1 << index;
      }
      const newlyPressed = buttons & ~this.previousGamepadButtons;
      this.gamepadConfirm = Boolean(newlyPressed & 1);
      this.gamepadBack = Boolean(newlyPressed & 2);
      this.gamepadPause = Boolean(newlyPressed & (1 << 9));
      this.anyPressed ||= newlyPressed !== 0;
      if (newlyPressed !== 0 || this.gamepadX !== 0 || this.gamepadY !== 0) this.usingGamepad = true;
    }
    this.previousGamepadButtons = buttons;
    this.player.move = Math.max(-1, Math.min(1, move));
    this.player.fire = fire;
    this.player.overdrive = overdrive;
    this.player.dash = dash;
    this.player.missile = missile;
  }

  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  wasReleased(code: string): boolean {
    return this.released.has(code);
  }

  endTick(): void {
    this.pressed.clear();
    this.released.clear();
    this.anyPressed = false;
    this.gamepadConfirm = false;
    this.gamepadBack = false;
    this.gamepadPause = false;
  }
}
