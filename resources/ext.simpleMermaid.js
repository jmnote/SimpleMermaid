( function () {
	var icons = require( './icons.json' );
	var sequences = require( './sequence.js' );
	var groups = new sequences.SequenceRegistry();
	var URL = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
	var I = {
		open: icons.cdxIconFullScreen,
		copy: icons.cdxIconCopy,
		check: icons.cdxIconCheck,
		close: icons.cdxIconClose,
		up: icons.cdxIconCollapse,
		down: icons.cdxIconExpand,
		left: icons.cdxIconPrevious,
		right: icons.cdxIconNext,
		reset: icons.cdxIconReload,
		plus: icons.cdxIconAdd,
		minus: icons.cdxIconSubtract
	};
	var COPY = {
		idle: { title: 'Copy', icon: I.copy },
		done: { title: 'Copied', icon: I.check }
	};
	var PAN = 80;
	var ZOOM = 0.2;
	var MAX = 2;
	var loadP;
	var initTheme = null;
	var active = 0;
	var wait = [];
	var items = [];
	var obs;
	var themeObs;
	var themeTimer;
	var resizeBound = false;
	var cleanupObs;
	var rtlScrollType;

	function load() {
		if ( !loadP ) {
			loadP = import( URL ).then( function ( mod ) {
				var m = mod && mod.default ? mod.default : mod;

				if ( !m || typeof m.render !== 'function' ) {
					throw new Error( 'Mermaid loaded, but the module API is unavailable.' );
				}

				return m;
			} ).catch( function ( err ) {
				loadP = null;
				throw err;
			} );
		}

		return loadP;
	}

	function el( tag, cls, text ) {
		var node = document.createElement( tag );

		if ( cls ) {
			node.className = cls;
		}

		if ( typeof text === 'string' ) {
			node.textContent = text;
		}

		return node;
	}

	function dir() {
		var value = document.documentElement && document.documentElement.dir;
		return value === 'rtl' || value === 'ltr' ? value : 'ltr';
	}

	function iconData( icon ) {
		var d = dir();
		var markup;
		var flip = false;

		if ( typeof icon === 'string' ) {
			return { markup: icon, flip: false };
		}

		if ( icon && typeof icon === 'object' ) {
			if ( icon.rtl && d === 'rtl' ) {
				markup = icon.rtl;
			} else if ( icon.ltr ) {
				markup = icon.ltr;
				flip = !!icon.shouldFlip && d === 'rtl';
			} else if ( typeof icon.default === 'string' ) {
				markup = icon.default;
			}
		}

		return { markup: markup || '', flip: flip };
	}

	function iconEl( icon ) {
		var data = iconData( icon );
		var svg = document.createElementNS( 'http://www.w3.org/2000/svg', 'svg' );

		svg.setAttribute( 'viewBox', '0 0 20 20' );
		svg.setAttribute( 'aria-hidden', 'true' );
		svg.setAttribute( 'focusable', 'false' );
		svg.setAttribute( 'xmlns:xlink', 'http://www.w3.org/1999/xlink' );
		svg.classList.add( 'simple-mermaid-btn__svg' );
		svg.innerHTML = data.markup;

		if ( data.flip ) {
			svg.classList.add( 'simple-mermaid-btn__svg--flip' );
		}

		return svg;
	}

	function setBtn( btn, title, icon ) {
		var wrap = el( 'span', 'simple-mermaid-btn__icon' );

		btn.title = title;
		btn.setAttribute( 'aria-label', title );
		btn.textContent = '';
		wrap.appendChild( iconEl( icon ) );
		btn.appendChild( wrap );
	}

	function btn( title, icon, cls ) {
		var node = el( 'button', 'simple-mermaid-btn simple-mermaid-btn--icon' + ( cls ? ' ' + cls : '' ) );

		node.type = 'button';
		setBtn( node, title, icon );
		return node;
	}

	function setCopy( s, cfg ) {
		s.copyBtn.classList.toggle( 'is-copied', cfg === COPY.done );
		setBtn( s.copyBtn, cfg.title, cfg.icon );
	}

	function list( $content ) {
		var root = $content && $content[ 0 ] ? $content[ 0 ] : document;

		return Array.prototype.slice.call(
			root.querySelectorAll( '.simple-mermaid[data-simple-mermaid="1"]' )
		).filter( function ( node ) {
			return !node.__simpleMermaidState;
		} );
	}

	function norm( src ) {
		return src.replace( /^(?:\r?\n)+/, '' );
	}

	function isDark() {
		var html = document.documentElement;

		return html.classList.contains( 'skin-theme-clientpref-night' ) || (
			html.classList.contains( 'skin-theme-clientpref-os' ) &&
			window.matchMedia &&
			window.matchMedia( '(prefers-color-scheme: dark)' ).matches
		);
	}

	function layout( s ) {
		var w = Math.max( 120, s.w * s.scale );
		var h = Math.max( 80, s.h * s.scale );

		s.surf.style.width = w + 'px';
		s.surf.style.height = h + 'px';
		s.surf.style.transform = 'translate(' + s.x + 'px, ' + s.y + 'px)';
		s.canvas.style.width = s.w + 'px';
		s.canvas.style.height = s.h + 'px';

		if ( s.svg ) {
			s.svg.style.width = s.w + 'px';
			s.svg.style.height = s.h + 'px';
			s.svg.style.transform = 'scale(' + s.scale + ')';
			s.svg.style.transformOrigin = 'top left';
		}
	}

	function clamp( n, min, max ) {
		return Math.min( max, Math.max( min, n ) );
	}

	function detectRtlScrollType() {
		var outer;
		var inner;

		if ( rtlScrollType ) {
			return rtlScrollType;
		}

		outer = document.createElement( 'div' );
		inner = document.createElement( 'div' );
		outer.dir = 'rtl';
		outer.style.cssText = 'position:absolute;visibility:hidden;overflow:scroll;width:4px;height:1px;';
		inner.style.width = '8px';
		inner.style.height = '1px';
		outer.appendChild( inner );
		document.body.appendChild( outer );

		if ( outer.scrollLeft > 0 ) {
			rtlScrollType = 'default';
		} else {
			outer.scrollLeft = 1;
			rtlScrollType = outer.scrollLeft === 0 ? 'negative' : 'reverse';
		}

		outer.remove();
		return rtlScrollType;
	}

	function isRtlScroll( s ) {
		return window.getComputedStyle( s.scroll ).direction === 'rtl';
	}

	function getScrollLeft( s ) {
		var max = s.scroll.scrollWidth - s.scroll.clientWidth;
		var value = s.scroll.scrollLeft;

		if ( !isRtlScroll( s ) ) {
			return value;
		}

		switch ( detectRtlScrollType() ) {
			case 'negative':
				return max + value;
			case 'reverse':
				return max - value;
			default:
				return value;
		}
	}

	function setScrollLeft( s, value ) {
		var max = Math.max( 0, s.scroll.scrollWidth - s.scroll.clientWidth );

		value = clamp( value, 0, max );
		if ( !isRtlScroll( s ) ) {
			s.scroll.scrollLeft = value;
			return;
		}

		switch ( detectRtlScrollType() ) {
			case 'negative':
				s.scroll.scrollLeft = value - max;
				break;
			case 'reverse':
				s.scroll.scrollLeft = max - value;
				break;
			default:
				s.scroll.scrollLeft = value;
		}
	}

	function resetTransform( s ) {
		s.scale = 1;
		s.x = 0;
		s.y = 0;
		layout( s );
	}

	function dialogBottomGutter( s ) {
		return parseFloat( window.getComputedStyle( s.stage, '::after' ).height ) || 0;
	}

	function resetView( s ) {
		s.stage.style.boxSizing = '';
		s.stage.style.paddingLeft = '';
		s.stage.style.paddingTop = '';
		resetTransform( s );
		window.requestAnimationFrame( function () {
			if ( !s.dialog.open ) {
				return;
			}

			s.x = Math.max( 0, ( s.scroll.clientWidth - s.surf.offsetWidth ) / 2 );
			s.y = Math.max( 0, ( s.scroll.clientHeight - s.surf.offsetHeight - dialogBottomGutter( s ) ) / 2 );
			layout( s );
			setScrollLeft( s, Math.max( 0, ( s.surf.offsetWidth - s.scroll.clientWidth ) / 2 ) );
			s.scroll.scrollTop = Math.max( 0, ( s.scroll.scrollHeight - s.scroll.clientHeight ) / 2 );
			syncPanControls( s );
		} );
	}

	function zoom( s, step ) {
		var previous = s.scale;
		var next = clamp( previous + step, 0.5, 4 );
		var centerX = ( getScrollLeft( s ) + s.scroll.clientWidth / 2 - s.x ) / previous;
		var centerY = ( s.scroll.scrollTop + s.scroll.clientHeight / 2 - s.y ) / previous;

		s.x = 0;
		s.y = 0;
		s.scale = next;
		layout( s );
		s.x = Math.max( 0, ( s.scroll.clientWidth - s.surf.offsetWidth ) / 2 );
		s.y = Math.max( 0, ( s.scroll.clientHeight - s.surf.offsetHeight ) / 2 );
		layout( s );
		setScrollLeft( s, s.x ? 0 : centerX * next + s.x - s.scroll.clientWidth / 2 );
		s.scroll.scrollTop = s.y ? 0 : centerY * next + s.y - s.scroll.clientHeight / 2;
		syncPanControls( s );
	}

	function resizeDialog( s ) {
		var centerX = getScrollLeft( s ) + s.scroll.clientWidth / 2 - s.x;
		var centerY = s.scroll.scrollTop + s.scroll.clientHeight / 2 - s.y;

		s.x = Math.max( 0, ( s.scroll.clientWidth - s.surf.offsetWidth ) / 2 );
		s.y = Math.max( 0, ( s.scroll.clientHeight - s.surf.offsetHeight - dialogBottomGutter( s ) ) / 2 );
		layout( s );
		setScrollLeft( s, s.x ? 0 : centerX + s.x - s.scroll.clientWidth / 2 );
		s.scroll.scrollTop = s.y ? 0 : centerY + s.y - s.scroll.clientHeight / 2;
		syncPanControls( s );
	}

	function syncPanControls( s ) {
		var maxLeft = s.scroll.scrollWidth - s.scroll.clientWidth;
		var maxTop = s.scroll.scrollHeight - s.scroll.clientHeight;

		s.leftBtn.disabled = getScrollLeft( s ) <= 0;
		s.rightBtn.disabled = getScrollLeft( s ) >= maxLeft - 1;
		s.upBtn.disabled = s.scroll.scrollTop <= 0;
		s.downBtn.disabled = s.scroll.scrollTop >= maxTop - 1;
	}

	function pan( s, x, y ) {
		setScrollLeft( s, getScrollLeft( s ) - x );
		s.scroll.scrollTop -= y;
		syncPanControls( s );
	}

	function showErr( s, err ) {
		s.root.setAttribute( 'data-mermaid-state', 'error' );
		s.err.hidden = false;
		s.err.textContent = err && err.message ? err.message : 'Failed to render Mermaid diagram.';
		console.error( 'SimpleMermaid:', err );
	}

	function hideErr( s ) {
		s.err.hidden = true;
		s.err.textContent = '';
	}

	function drain() {
		var s;

		while ( active < MAX && wait.length ) {
			s = wait.shift();
			s.queued = false;

			if ( s.sequenceError || s.busy || !document.body || !document.body.contains( s.root ) ) {
				continue;
			}

			active++;
			( function ( cur ) {
				cur.busy = true;
				var token = ++cur.token;
				var source = cur.selectedSource || cur.src;
				load()
					.then( function ( m ) {
						return renderOne( cur, m, source, token );
					} )
					.catch( function ( err ) {
						if ( token === cur.token && cur.root.isConnected ) {
							showErr( cur, err );
						}
					} )
					.finally( function () {
						active--;
						cur.busy = false;
						if ( cur.requeue ) {
							cur.requeue = false;
							queue( cur, true );
						}
						drain();
					} );
			}( s ) );
		}
	}

	function queue( s, front ) {
		if ( s.sequenceError || !s.root.isConnected || s.queued ) {
			return;
		}

		if ( s.busy ) {
			s.requeue = true;
			return;
		}

		s.queued = true;
		if ( front ) {
			wait.unshift( s );
		} else {
			wait.push( s );
		}
		drain();
	}

	function near(node) {
		var rect = node.getBoundingClientRect();
		var margin = window.innerHeight || 0;

		return rect.bottom >= -margin && rect.top <= ( window.innerHeight || 0 ) + margin;
	}

	function ensureObs() {
		if ( obs || !window.IntersectionObserver ) {
			return;
		}

		obs = new IntersectionObserver( function ( entries ) {
			entries.forEach( function ( entry ) {
				var s = entry.target.__simpleMermaidState;

				if ( !entry.isIntersecting || !s ) {
					return;
				}

				obs.unobserve( entry.target );
				queue( s, false );
			} );
		}, {
			rootMargin: '100% 0px'
		} );
	}

	function openDialog( s ) {
		if ( !s.svg || !s.dialogSupported ) {
			return;
		}

		if ( s.dialog.open ) {
			return;
		}

		s.inlineScrollLeft = getScrollLeft( s );
		s.inlineScrollTop = s.scroll.scrollTop;
		s.dialogCanvas.appendChild( s.viewport );
		s.actions.hidden = true;
		s.dialog.showModal();
		resetView( s );
	}

	function closeDialog( s ) {
		if ( s.viewport.parentNode === s.dialogCanvas ) {
			s.root.insertBefore( s.viewport, s.err );
		}
		s.actions.hidden = false;
		resetTransform( s );
		setScrollLeft( s, s.inlineScrollLeft );
		s.scroll.scrollTop = s.inlineScrollTop;

		if ( s.dialog.open ) {
			s.dialog.close();
		}
	}

	function pulseCopy( s ) {
		clearTimeout( s.copyTimer );
		setCopy( s, COPY.done );
		s.copyTimer = setTimeout( function () {
			setCopy( s, COPY.idle );
		}, 1200 );
	}

	function copyText( text ) {
		if ( navigator.clipboard && window.isSecureContext !== false ) {
			return navigator.clipboard.writeText( text );
		}

		return new Promise( function ( resolve, reject ) {
			var area = document.createElement( 'textarea' );

			area.value = text;
			area.setAttribute( 'readonly', '' );
			area.style.position = 'fixed';
			area.style.top = '-9999px';
			document.body.appendChild( area );
			area.select();

			try {
				if ( document.execCommand( 'copy' ) ) {
					resolve();
				} else {
					reject( new Error( 'Copy command failed.' ) );
				}
			} catch ( err ) {
				reject( err );
			} finally {
				document.body.removeChild( area );
			}
		} );
	}

	function renderOne( s, m, source, token ) {
		if ( token !== s.token || !s.root.isConnected ) {
			return;
		}
		var id = 'simple-mermaid-' + Date.now() + '-' + Math.random().toString( 36 ).slice( 2 );
		var theme = isDark() ? 'dark' : 'default';

		s.root.setAttribute( 'data-mermaid-state', 'loading' );
		s.theme = theme;
		hideErr( s );

		if ( initTheme !== theme ) {
			m.initialize( {
				startOnLoad: false,
				securityLevel: 'strict',
				theme: theme
			} );
			initTheme = theme;
		}

		return m.render( id, source ).then( function ( out ) {
			var box;

			if ( token !== s.token || !s.root.isConnected ) {
				return;
			}

			s.canvas.innerHTML = out.svg;
			s.svg = s.canvas.querySelector( 'svg' );

			if ( !s.svg ) {
				throw new Error( 'Mermaid returned no SVG output.' );
			}

			if ( typeof out.bindFunctions === 'function' ) {
				out.bindFunctions( s.canvas );
			}

			s.svg.style.maxWidth = 'none';
			s.svg.removeAttribute( 'width' );
			s.svg.removeAttribute( 'height' );

			if ( s.svg.viewBox && s.svg.viewBox.baseVal && s.svg.viewBox.baseVal.width ) {
				s.w = s.svg.viewBox.baseVal.width;
				s.h = s.svg.viewBox.baseVal.height;
			} else if ( s.svg.getBBox ) {
				box = s.svg.getBBox();
				s.w = box.width || 320;
				s.h = box.height || 180;
			} else {
				s.w = 320;
				s.h = 180;
			}

			layout( s );

			if ( s.selectedStage ) {
				s.root.setAttribute( 'data-rendered-stage', s.selectedStage );
			}
			s.root.setAttribute( 'data-mermaid-state', 'rendered' );
			s.openBtn.disabled = !s.dialogSupported;
		} );
	}

	function copy( s ) {
		copyText( s.src )
			.then( function () {
				pulseCopy( s );
			} )
			.catch( function ( err ) {
				console.error( 'SimpleMermaid:', err );
			} );
	}

	function syncThemeLater() {
		clearTimeout( themeTimer );
		themeTimer = setTimeout( function () {
			items.forEach( function ( s ) {
				if ( document.body && document.body.contains( s.root ) && s.theme !== ( isDark() ? 'dark' : 'default' ) ) {
					queue( s, true );
				}
			} );
		}, 50 );
	}

	function ensureThemeObs() {
		if ( themeObs || !window.MutationObserver || !document.body ) {
			return;
		}

		themeObs = new MutationObserver( syncThemeLater );
		themeObs.observe( document.documentElement, {
			attributes: true,
			attributeFilter: [ 'class' ]
		} );
	}

	function ensureDialogResize() {
		if ( resizeBound ) {
			return;
		}

		window.addEventListener( 'resize', function () {
			items.forEach( function ( s ) {
				if ( s.dialog.open ) {
					resizeDialog( s );
				}
			} );
		} );
		resizeBound = true;
	}

	function cleanupDetachedItems() {
		items = items.filter( function ( s ) {
			if ( document.body && document.body.contains( s.root ) ) {
				return true;
			}

			if ( obs ) {
				obs.unobserve( s.root );
			}
			if ( s.dialog.open && s.dialogSupported ) {
				s.dialog.close();
			}
			s.token++;
			if ( s.unsubscribeSequence ) { s.unsubscribeSequence(); }
			if ( s.releaseSequence ) { s.releaseSequence(); }
			s.dialog.remove();
			return false;
		} );
	}

	function ensureDialogCleanup() {
		if ( cleanupObs || !window.MutationObserver || !document.body ) {
			return;
		}

		cleanupObs = new MutationObserver( cleanupDetachedItems );
		cleanupObs.observe( document.body, {
			childList: true,
			subtree: true
		} );
	}

	function setupSequence( s ) {
		if ( !/^sequence(?:\s|$)/.test( s.src.trim() ) ) {
			return;
		}
		s.root.classList.add( 'simple-mermaid-sequence' );
		var stages = sequences.parseSequence( s.src );
		var group = s.root.getAttribute( 'data-sequence-group' );
		var acquired = group === null ? { controller: new sequences.StageController( stages ) } : groups.acquire( group, stages );
		s.releaseSequence = acquired.release;
		var controller = acquired.controller;
		var nav = el( 'div', 'simple-mermaid-sequence-nav' );
		nav.setAttribute( 'role', 'group' );
		nav.setAttribute( 'aria-label', 'Sequence stages' );
		var status = el( 'div', 'simple-mermaid-sequence-status' );
		status.setAttribute( 'aria-live', 'polite' );
		var buttons = stages.map( function ( stage ) {
			var b = el( 'button', 'simple-mermaid-btn', stage.label );
			b.type = 'button';
			b.setAttribute( 'data-sequence-stage', stage.id );
			b.addEventListener( 'click', function () { controller.select( stage.id ); } );
			nav.appendChild( b );
			return b;
		} );
		nav.appendChild( status );
		s.viewport.insertBefore( nav, s.scroll );
		s.unsubscribeSequence = controller.subscribe( function ( selected ) {
			var index = stages.findIndex( function ( stage ) { return stage.id === selected.id; } );
			var initial = !s.selectedStage;
			s.selectedStage = selected.id;
			s.selectedSource = stages[index].source;
			buttons.forEach( function ( b, i ) { b.setAttribute( 'aria-pressed', String( i === index ) ); } );
			status.textContent = 'Stage ' + ( index + 1 ) + ' of ' + stages.length + ': ' + stages[index].label;
			s.root.setAttribute( 'data-selected-stage', selected.id );
			if ( !initial ) {
				s.token++;
				s.root.removeAttribute( 'data-rendered-stage' );
				s.root.setAttribute( 'data-mermaid-state', 'loading' );
				s.canvas.textContent = '';
				s.svg = null;
				s.openBtn.disabled = true;
				hideErr( s );
				queue( s, true );
			}
		} );
	}

	function mount(node) {
		var s = {
			root: node,
			src: norm( node.textContent ),
			theme: null,
			scale: 1,
			x: 0,
			y: 0,
			w: 320,
			h: 180,
			token: 0,
			queued: false,
			busy: false,
			requeue: false,
			dialogSupported: false,
			inlineScrollLeft: 0,
			inlineScrollTop: 0
		};
		var actions = el( 'div', 'simple-mermaid-actions' );
		var openBtn = btn( 'Open diagram', I.open, 'simple-mermaid-top-btn' );
		var copyBtn = btn( COPY.idle.title, COPY.idle.icon, 'simple-mermaid-top-btn' );
		var viewport = el( 'div', 'simple-mermaid-viewport' );
		var scroll = el( 'div', 'simple-mermaid-scroll' );
		var stage = el( 'div', 'simple-mermaid-stage' );
		var surf = el( 'div', 'simple-mermaid-surface' );
		var canvas = el( 'div', 'simple-mermaid-canvas' );
		var err = el( 'div', 'simple-mermaid-error' );
		var dialog = el( 'dialog', 'simple-mermaid-dialog' );
		var controls = el( 'div', 'simple-mermaid-dialog__controls' );
		var pad = el( 'div', 'simple-mermaid-dialog__pad' );
		var zoomCol = el( 'div', 'simple-mermaid-dialog__zoom' );
		var dialogCanvas = el( 'div', 'simple-mermaid-dialog__canvas' );
		var closeBtn = btn( 'Close diagram', I.close, 'simple-mermaid-dialog__close' );
		var plusBtn = btn( 'Zoom in', I.plus, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--zoom-in' );
		var minusBtn = btn( 'Zoom out', I.minus, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--zoom-out' );
		var upBtn = btn( 'Pan up', I.up, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--up' );
		var leftBtn = btn( 'Pan left', I.left, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--left' );
		var resetBtn = btn( 'Reset view', I.reset, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--reset' );
		var rightBtn = btn( 'Pan right', I.right, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--right' );
		var downBtn = btn( 'Pan down', I.down, 'simple-mermaid-dialog__ctl simple-mermaid-dialog__pad--down' );

		node.__simpleMermaidState = s;
		node.classList.remove( 'mermaid' );
		node.setAttribute( 'data-simple-mermaid-mounted', '1' );
		node.setAttribute( 'data-mermaid-state', 'idle' );
		node.textContent = '';

		err.hidden = true;
		err.setAttribute( 'role', 'status' );
		dialog.setAttribute( 'aria-label', 'Mermaid diagram' );
		s.dialogSupported = typeof dialog.showModal === 'function' && typeof dialog.close === 'function';
		openBtn.disabled = true;

		actions.appendChild( openBtn );
		actions.appendChild( copyBtn );
		zoomCol.appendChild( closeBtn );
		pad.appendChild( plusBtn );
		pad.appendChild( upBtn );
		pad.appendChild( leftBtn );
		pad.appendChild( resetBtn );
		pad.appendChild( rightBtn );
		pad.appendChild( downBtn );
		pad.appendChild( minusBtn );
		controls.appendChild( pad );
		controls.appendChild( zoomCol );
		dialog.appendChild( controls );
		dialog.appendChild( dialogCanvas );

		surf.appendChild( canvas );
		stage.appendChild( surf );
		scroll.appendChild( stage );
		viewport.appendChild( actions );
		viewport.appendChild( scroll );
		node.appendChild( viewport );
		node.appendChild( err );
		document.body.appendChild( dialog );

		openBtn.addEventListener( 'click', function () {
			openDialog( s );
		} );
		copyBtn.addEventListener( 'click', function () {
			copy( s );
		} );
		closeBtn.addEventListener( 'click', function () {
			closeDialog( s );
		} );
		plusBtn.addEventListener( 'click', function () {
			zoom( s, ZOOM );
		} );
		minusBtn.addEventListener( 'click', function () {
			zoom( s, -ZOOM );
		} );
		upBtn.addEventListener( 'click', function () {
			pan( s, 0, PAN );
		} );
		leftBtn.addEventListener( 'click', function () {
			pan( s, PAN, 0 );
		} );
		resetBtn.addEventListener( 'click', function () {
			resetView( s );
		} );
		rightBtn.addEventListener( 'click', function () {
			pan( s, -PAN, 0 );
		} );
		downBtn.addEventListener( 'click', function () {
			pan( s, 0, -PAN );
		} );
		scroll.addEventListener( 'scroll', function () {
			if ( dialog.open ) {
				syncPanControls( s );
			}
		} );
		dialog.addEventListener( 'click', function ( event ) {
			if ( event.target === dialog ) {
				closeDialog( s );
			}
		} );
		dialog.addEventListener( 'close', function () {
			closeDialog( s );
		} );

		s.scroll = scroll;
		s.upBtn = upBtn;
		s.leftBtn = leftBtn;
		s.rightBtn = rightBtn;
		s.downBtn = downBtn;
		s.stage = stage;
		s.surf = surf;
		s.canvas = canvas;
		s.err = err;
		s.openBtn = openBtn;
		s.copyBtn = copyBtn;
		s.viewport = viewport;
		s.actions = actions;
		s.dialog = dialog;
		s.dialogCanvas = dialogCanvas;

		layout( s );
		items.push( s );
		try {
			setupSequence( s );
		} catch ( err ) {
			s.sequenceError = true;
			showErr( s, err );
			return;
		}

		if ( near( node ) || !obs ) {
			queue( s, true );
		} else {
			obs.observe( node );
		}
	}

	function render( $content ) {
		var nodes = list( $content );

		if ( !nodes.length ) {
			return;
		}

		ensureThemeObs();
		ensureDialogResize();
		ensureDialogCleanup();
		ensureObs();
		nodes.forEach( mount );
	}

	window.addEventListener( 'beforeprint', function () {
		items.forEach( function ( s ) {
			if ( s.selectedStage && s.dialog.open ) {
				closeDialog( s );
			}
		} );
	} );
	mw.hook( 'wikipage.content' ).add( render );
}() );
