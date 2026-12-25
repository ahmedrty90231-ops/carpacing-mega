/** Shared analog input written by the touch UI and the keyboard. */
export const touchInput = {
  steer: 0, // -1 (left) .. 1 (right)
  steering: false, // finger currently on the wheel
  arrowLeft: false, // ◀ button of the "arrows" scheme
  arrowRight: false,
  throttle: 0,
  brake: 0,
  clutch: 0, // 1 = pedal fully pressed
  clutchTouched: false,
  handbrake: false,
  horn: false,
};

export const keys = new Set<string>();

export function resetInput() {
  touchInput.steer = 0;
  touchInput.steering = false;
  touchInput.arrowLeft = false;
  touchInput.arrowRight = false;
  touchInput.throttle = 0;
  touchInput.brake = 0;
  touchInput.clutch = 0;
  touchInput.clutchTouched = false;
  touchInput.handbrake = false;
  touchInput.horn = false;
  keys.clear();
}
