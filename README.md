# Meet Invisibility

The extension adds an **Invisibility** control to Google Meet on desktop Chrome. Only the sender installs it. When active, the sender’s tile shows the full captured room with brightness and color adjusted to the live camera.

## Install

1. In desktop Chrome, open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose `D:\GoogleMeetExtension`, the folder containing `manifest.json`. If you moved the folder, choose its current location.
3. Open or reload your Google Meet tab. In Meet, allow the usual camera and microphone permissions. Turn off Meet backgrounds, blur, framing and other video effects.
4. Keep the camera fixed. Open **Invisibility** in the upper-left, then select **Capture empty room**. Step fully out of frame within four seconds and wait for **Room captured**. First use may take a moment to load the local models before the countdown starts.

After updating an existing installation, use **Reload** on the **Meet Invisibility** card in `chrome://extensions`, then reload Meet and capture the room again.

## Use the effect

- Use one hand near your chin. Hold your index and middle fingers upright and together. Curl your ring finger and little finger, and keep your wrist and fingertips visible. Either hand works.
- Hold for about half a second. The detector tolerates a brief tracking dropout and curled fingers tucked across your palm. Lower your hand briefly to rearm. Repeat the same pose to come back. The model continues to see the original camera while you are hidden.
- **Go invisible** and **Restore camera** work without a pose. Press **Alt + Shift + I** with the Meet tab focused for a quick restore. Turn off **Ninja pose detection** to use the buttons only.
- When you go invisible, the outgoing video fades from the live camera to the room capture over about a third of a second. Restore switches straight back to the camera.
- While invisible, your entire outgoing frame comes from the captured room. The extension measures brightness and color in the parts of the live camera view clear of your body and adjusts the captured room gradually. If too little of the room is visible, it keeps the last usable match. The stored room and objects stay still during invisibility.
- Capture again if you move the camera, change the room layout, or make a large lighting change. The room capture is held in memory in the Meet tab and is cleared when you reload it.
- A short whoosh plays when you vanish and a pop plays when you reappear. Both play on your device by default. Turn off **Play sounds on this device** to silence your own playback. Other participants hear the cues when the extension detects an active, unmuted Meet microphone. If Meet’s UI language or button text differs from supported English labels, the cues can still play locally. Meet or the receiving device may suppress short sounds through noise processing.

## Video reactions

Hold a gesture for roughly half to three-quarters of a second. When a gesture needs two hands, show both at the same time. Lower your hands before repeating. Reactions work as soon as the local models load, including before room capture. Open **Video reactions** for manual controls or turn off **Reaction gestures** to use the buttons alone.

| Gesture | Reaction |
| --- | --- |
| One upright open palm | Raised-hand badge on your video |
| Heart shape with both hands | Floating hearts |
| One thumb up | Thumbs-up bubble |
| Two thumbs up | Fireworks behind you |
| One thumb down | Thumbs-down bubble |
| Two thumbs down | Clouds and rain |
| One wide peace sign | Rising balloons |
| Two wide peace signs | Falling confetti |
| Two rock-on signs, index and little fingers raised | Laser beams |

Keep the fingers together for the ninja pose and spread them into a V for the peace sign. The raised-hand badge is part of your video. Use Meet’s **Raise hand** control for the meeting’s native queue.

The raised-hand and thumb badges float for two seconds in round blue-gray glass bubbles with white symbols and two smaller bubbles trailing down to the right. Hearts and translucent balloons drift upward, confetti falls in layers, and the camera separates you from the fireworks and laser beams behind you.

## Verify on a second device

1. Join a test meeting on the extension computer. Use a second device with headphones and its microphone muted to avoid feedback. Join that device as a normal participant.
2. On the extension computer, capture the empty room and return to your seat. On the second device, pin the sender’s tile.
3. Select **Go invisible**. Look for a short, smooth fade into the full-frame room capture. Once the fade completes, movement in the live room stays out of the outgoing tile. With the sender’s mic unmuted, listen for the whoosh.
4. Hold the one-handed pose to restore. Listen for the pop. Keep holding to check that it does not toggle again. Lower your hand, then repeat the pose to disappear. Press **Alt + Shift + I** to restore.
5. Mute the sender in Meet. Repeat hide and restore. With local sounds on, the sender hears the cues on their device while the second device stays silent. Unmute, speak, and check that normal microphone audio is still audible.
6. Turn the camera off and back on. Confirm that the live camera resumes visibly and recapture the room if prompted.
7. Try the reaction buttons and gestures. On the second device, confirm the animations appear in the sender’s tile and clear when they finish.

The test suite checks all nine gesture mappings with hand-landmark fixtures. Headless Chrome checks all nine animations on the outgoing canvas, plus decoded reaction video on a receiving WebRTC peer. The second-device steps above verify physical gestures and Google Meet’s live behavior on your setup.

## Limits

The effect works best with a fixed camera and mostly even lighting. It can match overall exposure and color, while new shadows, moving objects, camera movement, and light changes confined to one area can still give away the switch. Lighting is sampled several times per second while hidden. The regular feed is capped at 1280 × 720 and 30 frames per second.

Treat invisibility as an effect. A model error, camera or tab interruption, or Meet pipeline change can reveal the live feed. Turn off the Meet camera for privacy. Background tabs and slow hardware can interrupt frame processing. The microphone still carries your voice when unmuted. Chrome may require a click in the tab to start Web Audio.

The integration uses standard browser capture and WebRTC APIs on the Meet page. Meet updates, managed Chrome policies, and other camera extensions can affect compatibility. This package is for desktop Google Meet in Chrome.

The package contains the models and WebAssembly runtime. Inference and room capture take place in the sender’s tab. The extension makes no external model requests, uploads, or recordings. Meet sends the resulting tracks as part of the call.
