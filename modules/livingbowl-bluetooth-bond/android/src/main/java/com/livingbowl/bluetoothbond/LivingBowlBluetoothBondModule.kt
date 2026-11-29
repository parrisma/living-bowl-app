package com.livingbowl.bluetoothbond

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.ConcurrentHashMap

private const val BOND_TIMEOUT_MS = 45_000L
private const val TAG = "LivingBowlBluetoothBond"

class LivingBowlBluetoothBondModule : Module() {
  private data class PendingBond(
    val context: Context,
    val device: BluetoothDevice,
    val receiver: BroadcastReceiver,
    val handler: Handler,
    val timeout: Runnable,
    val promise: Promise,
    var receiverRegistered: Boolean = false
  )

  private val pendingBonds = ConcurrentHashMap<String, PendingBond>()

  override fun definition() = ModuleDefinition {
    Name("LivingBowlBluetoothBond")

    AsyncFunction("createBond") { deviceAddress: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      if (context == null) {
        promise.reject("E_BLUETOOTH_UNAVAILABLE", "The Android application context is unavailable.", null)
        return@AsyncFunction
      }

      Handler(Looper.getMainLooper()).post {
        startBond(context, deviceAddress, promise)
      }
    }

    OnDestroy {
      pendingBonds.entries.toList().forEach { (address, pending) ->
        finishBond(address, pending, "Pairing was interrupted because the BLE manager was destroyed.")
      }
    }
  }

  private fun startBond(context: Context, deviceAddress: String, promise: Promise) {
    if (
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
    ) {
      promise.reject("E_BLUETOOTH_PERMISSION", "Bluetooth Connect permission is required to pair this device.", null)
      return
    }

    val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    if (adapter == null || !adapter.isEnabled) {
      promise.reject("E_BLUETOOTH_UNAVAILABLE", "Bluetooth is not available or is turned off.", null)
      return
    }

    val device = try {
      adapter.getRemoteDevice(deviceAddress)
    } catch (error: IllegalArgumentException) {
      promise.reject("E_INVALID_BLUETOOTH_ADDRESS", "The scanned device address is invalid.", error)
      return
    }

    if (device.bondState == BluetoothDevice.BOND_BONDED) {
      promise.resolve(true)
      return
    }
    if (pendingBonds.containsKey(device.address)) {
      promise.reject("E_BOND_IN_PROGRESS", "Pairing is already in progress for this device.", null)
      return
    }

    val handler = Handler(Looper.getMainLooper())
    lateinit var pending: PendingBond
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action != BluetoothDevice.ACTION_BOND_STATE_CHANGED) {
          return
        }
        val changedDevice = intent.getBluetoothDevice() ?: return
        if (changedDevice.address != device.address) {
          return
        }

        when (intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE)) {
          BluetoothDevice.BOND_BONDED -> {
            if (device.bondState == BluetoothDevice.BOND_BONDED) {
              finishBond(device.address, pending, null)
            }
          }
          BluetoothDevice.BOND_NONE -> {
            if (
              intent.getIntExtra(BluetoothDevice.EXTRA_PREVIOUS_BOND_STATE, BluetoothDevice.BOND_NONE) ==
              BluetoothDevice.BOND_BONDING &&
              device.bondState == BluetoothDevice.BOND_NONE
            ) {
              finishBond(device.address, pending, "Android pairing did not complete.")
            }
          }
        }
      }
    }
    val timeout = Runnable {
      finishBond(device.address, pending, "Timed out waiting for Android pairing.")
    }
    pending = PendingBond(context, device, receiver, handler, timeout, promise)

    if (pendingBonds.putIfAbsent(device.address, pending) != null) {
      promise.reject("E_BOND_IN_PROGRESS", "Pairing is already in progress for this device.", null)
      return
    }

    try {
      ContextCompat.registerReceiver(
        context,
        receiver,
        IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED),
        ContextCompat.RECEIVER_EXPORTED
      )
      pending.receiverRegistered = true
      handler.postDelayed(timeout, BOND_TIMEOUT_MS)
      if (device.bondState != BluetoothDevice.BOND_BONDING && !device.createBond()) {
        if (device.bondState == BluetoothDevice.BOND_BONDED) {
          finishBond(device.address, pending, null)
        } else {
          finishBond(device.address, pending, "Android could not start pairing with this device.")
        }
      }
    } catch (error: SecurityException) {
      finishBond(device.address, pending, "Bluetooth permission was denied while starting pairing.", error)
    } catch (error: IllegalArgumentException) {
      finishBond(device.address, pending, "Android could not register the pairing result listener.", error)
    }
  }

  private fun finishBond(address: String, pending: PendingBond, failure: String?, cause: Throwable? = null) {
    if (!pendingBonds.remove(address, pending)) {
      return
    }
    pending.handler.removeCallbacks(pending.timeout)
    if (pending.receiverRegistered) {
      pending.receiverRegistered = false
      try {
        pending.context.unregisterReceiver(pending.receiver)
      } catch (error: IllegalArgumentException) {
        Log.w(TAG, "Unable to unregister the pairing result listener.", error)
      }
    }

    if (failure == null) {
      pending.promise.resolve(true)
    } else {
      pending.promise.reject("E_BLUETOOTH_PAIRING_FAILED", failure, cause)
    }
  }

  @Suppress("DEPRECATION")
  private fun Intent.getBluetoothDevice(): BluetoothDevice? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
    } else {
      getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
    }
  }
}
