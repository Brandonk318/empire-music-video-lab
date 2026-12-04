import * as Tone from "tone";

export type SpaceChain = {
  input: Tone.Gain;
  set: (delay: number, feedback: number, room: number) => void;
  dispose: () => void;
};

export async function createSpace(destination: Tone.ToneAudioNode): Promise<SpaceChain> {
  const input = new Tone.Gain(1);
  const delay = new Tone.FeedbackDelay({
    delayTime: "8n",
    feedback: 0.32,
    wet: 1,
  });
  const reverb = new Tone.Reverb({
    decay: 1.6,
    preDelay: 0.012,
    wet: 1,
  });
  const delaySend = new Tone.Gain(0);
  const roomSend = new Tone.Gain(0);

  input.connect(delay);
  delay.connect(delaySend);
  delaySend.connect(destination);

  input.connect(reverb);
  reverb.connect(roomSend);
  roomSend.connect(destination);

  await reverb.generate();

  const writeFeedback = (amount: number) => {
    delay.feedback.value = Math.min(0.85, Math.max(0, amount));
  };

  return {
    input,
    set(delay, feedback, room) {
      delaySend.gain.value = delay;
      writeFeedback(feedback);
      roomSend.gain.value = room;
    },
    dispose() {
      input.dispose();
      delay.dispose();
      reverb.dispose();
      delaySend.dispose();
      roomSend.dispose();
    },
  };
}
