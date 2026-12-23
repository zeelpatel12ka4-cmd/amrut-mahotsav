import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'i18n.dart';

/// TRD §12: Explicitly displays offline state and directs volunteers to paper sheets.
/// Offline QR acceptance is strictly prohibited.
class ConnectivityGuardBanner extends StatefulWidget {
  final AppLocaleController locale;
  final ValueChanged<bool>? onStatusChanged;

  const ConnectivityGuardBanner({
    super.key,
    required this.locale,
    this.onStatusChanged,
  });

  @override
  State<ConnectivityGuardBanner> createState() => _ConnectivityGuardBannerState();
}

class _ConnectivityGuardBannerState extends State<ConnectivityGuardBanner> {
  StreamSubscription<List<ConnectivityResult>>? _sub;
  bool _isOnline = true;

  @override
  void initState() {
    super.initState();
    Connectivity().checkConnectivity().then(_apply);
    _sub = Connectivity().onConnectivityChanged.listen(_apply);
  }

  void _apply(List<ConnectivityResult> results) {
    final online = results.any((r) => r != ConnectivityResult.none);
    if (online != _isOnline && mounted) {
      setState(() => _isOnline = online);
      widget.onStatusChanged?.call(online);
    }
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_isOnline) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      color: const Color(0xFFB71C1C),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(
        children: [
          const Icon(Icons.wifi_off, color: Colors.white, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              widget.locale.tr(
                'ઓફલાઇન — હાજરી નોંધણી માટે નંબરવાળી પેપર શીટનો ઉપયોગ કરો.',
                'OFFLINE — Use numbered paper attendance sheets. Check-in blocked until online.',
              ),
              style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
